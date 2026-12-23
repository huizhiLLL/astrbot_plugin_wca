from __future__ import annotations

import asyncio
import base64
import binascii
import re
from pathlib import Path
from urllib.parse import unquote

import aiohttp

import astrbot.api.message_components as Comp
from astrbot.api import logger
from astrbot.api.event import AstrMessageEvent, filter

from ..clients.cuberoot_photo_api import (
    CubeRootPhotoAPIClient,
    MAX_IMAGE_BYTES,
    PhotoError,
)
from ..core.photo_results import (
    SUMMARY_FOOTER,
    PhotoResultCache,
    format_alternatives,
    format_summary,
    matched_categories,
    puzzle_size,
)

QUERY_HEADING = re.compile(r"^1\. [^\n]+ · ")


def quoted_query(event: AstrMessageEvent) -> tuple[Comp.Reply, str] | None:
    for component in event.get_messages():
        if not isinstance(component, Comp.Reply):
            continue
        if str(component.sender_id) != str(event.get_self_id()):
            continue
        text = component.message_str or "\n".join(
            part.text
            for part in (component.chain or [])
            if isinstance(part, Comp.Plain)
        )
        text = text.strip()
        if QUERY_HEADING.match(text) and text.endswith("\n\n" + SUMMARY_FOOTER):
            return component, text
    return None


class PhotoFollowUpFilter(filter.CustomFilter):
    def filter(self, event: AstrMessageEvent, cfg) -> bool:
        text = photo_command_text(event)
        return bool(re.fullmatch(r"[0-9]{1,3}", text) and quoted_query(event))


def photo_command_text(event: AstrMessageEvent) -> str:
    """允许 QQ 引用附带的作者艾特，保留已剥离唤醒前缀的正文。"""
    text = event.get_message_str()
    authors = {
        str(c.sender_id) for c in event.get_messages() if isinstance(c, Comp.Reply)
    }
    for component in event.get_messages():
        if isinstance(component, Comp.At):
            if str(component.qq) not in authors | {str(event.get_self_id())}:
                return ""
            text = text.replace(f"@{component.name}({component.qq})", "", 1)
    return text.strip()


class PhotoCommandFilter(filter.CustomFilter):
    def filter(self, event: AstrMessageEvent, cfg) -> bool:
        return photo_command_text(event) == "公式"


def query_scope(event: AstrMessageEvent) -> tuple[str, ...]:
    group = event.get_group_id()
    return (
        str(event.get_platform_id()),
        str(event.get_self_id()),
        "group" if group else "private",
        str(group or event.get_sender_id()),
    )


async def image_bytes(image: Comp.Image) -> bytes:
    value = image.url or image.file or image.path
    if not value:
        raise PhotoError("image_unavailable")
    if value.startswith(("https://", "http://")):
        async with aiohttp.ClientSession(
            timeout=aiohttp.ClientTimeout(total=15)
        ) as session:
            async with session.get(value, max_redirects=3) as response:
                response.raise_for_status()
                if (
                    response.content_length
                    and response.content_length > MAX_IMAGE_BYTES
                ):
                    raise PhotoError("image_too_large")
                data = bytearray()
                async for chunk in response.content.iter_chunked(65536):
                    data.extend(chunk)
                    if len(data) > MAX_IMAGE_BYTES:
                        raise PhotoError("image_too_large")
                return bytes(data)
    if value.startswith("base64://"):
        encoded = value.removeprefix("base64://")
        if len(encoded) > 4 * ((MAX_IMAGE_BYTES + 2) // 3):
            raise PhotoError("image_too_large")
        try:
            return base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error) as error:
            raise PhotoError("image_unavailable") from error
    if value.startswith("file:///"):
        value = unquote(value[8:])
        if not re.match(r"^[A-Za-z]:", value):
            value = "/" + value.lstrip("/")
    path = Path(value)

    def read() -> bytes:
        with path.open("rb") as handle:
            data = handle.read(MAX_IMAGE_BYTES + 1)
        if len(data) > MAX_IMAGE_BYTES:
            raise PhotoError("image_too_large")
        return data

    return await asyncio.to_thread(read)


ERROR_MESSAGES = {
    "image_too_large": "图片有点大哦，缩小后再试试~",
    "image_unavailable": "图片读取失败啦，请重新发图后再引用查询哦~",
    "invalid_image": "这张图片读不了呢，换张 JPG、PNG 或 WebP 试试~",
    "timeout": "识别超时啦，换张清晰的照片再试试~",
    "rate_limited": "查询的人有点多呢，稍后再试试吧~",
    "unavailable": "识别出了点小状况，请稍后再试哦~",
}
RECOGNITION_MESSAGES = {
    "no-grid": "没看清魔方呢，请拍全顶面和两侧顶层哦~",
    "uncertain-colors": "颜色没看清呢，换个光线好些的角度再拍一次吧~",
    "ambiguous": "这张照片没能识别出来，换个角度再试试吧~",
    "invalid": "魔方状态对不上哦，请确认配色和前两层状态~",
}


def recognition_message(status: str, result: dict) -> str:
    if status == "invalid" and puzzle_size(result) == 2:
        assumptions = result.get("assumptions")
        stage = assumptions.get("pocketStage") if isinstance(assumptions, dict) else None
        if stage == "last-slot":
            return "没认出符合条件的二阶状态哦，请确认底面三格同色和标准配色~"
        return "没认出符合条件的二阶状态哦，请确认底面同色和标准配色~"
    if status == "invalid" and puzzle_size(result) == 4:
        return "没认出四阶特殊情况哦，请确认底下三层已复原、棱块已配对并核对标准配色~"
    return RECOGNITION_MESSAGES.get(status, "")


class WCAPhotoService:
    def __init__(self, reaction_feedback):
        self.client = CubeRootPhotoAPIClient()
        self.cache = PhotoResultCache()
        self.reaction_feedback = reaction_feedback
        self._lock = asyncio.Lock()

    async def handle(self, event: AstrMessageEvent):
        event.should_call_llm(False)
        try:
            images = [
                part
                for reply in event.get_messages()
                if isinstance(reply, Comp.Reply)
                for part in (reply.chain or [])
                if isinstance(part, Comp.Image)
            ]
            if not images:
                yield event.plain_result("请引用一张魔方照片发送“公式”哦~").use_t2i(
                    False
                )
                return
            if len(images) != 1:
                yield event.plain_result("一次只能识别一张图片哦~").use_t2i(False)
                return
            if self._lock.locked():
                yield event.plain_result("还在识别另一张图片，稍等一下哦~").use_t2i(
                    False
                )
                return
            async with self._lock:
                await self.reaction_feedback.send_processing_reaction(event)
                try:
                    body = await image_bytes(images[0])
                    result = await self.client.recognize(body)
                except PhotoError as error:
                    logger.warning(f"拍照识别失败：{error.code}")
                    yield event.plain_result(
                        ERROR_MESSAGES.get(error.code, ERROR_MESSAGES["unavailable"])
                    ).use_t2i(False)
                    return
                except (OSError, aiohttp.ClientError, TimeoutError):
                    yield event.plain_result(
                        ERROR_MESSAGES["image_unavailable"]
                    ).use_t2i(False)
                    return
                status = result.get("status")
                if status in RECOGNITION_MESSAGES:
                    text = recognition_message(status, result)
                elif matched_categories(result):
                    text = format_summary(result)
                    try:
                        message_id = await asyncio.wait_for(
                            self._send_summary(event, text), 15
                        )
                    except Exception as error:
                        logger.warning(f"发送拍照结果失败：{type(error).__name__}")
                        yield event.plain_result(ERROR_MESSAGES["unavailable"]).use_t2i(
                            False
                        )
                        return
                    if message_id is not None:
                        self.cache.put(query_scope(event), result, message_id)
                        return
                    text = text.removesuffix("\n\n" + SUMMARY_FOOTER)
                elif status == "ok" and not result.get("results"):
                    text = "已经复原啦，无需公式~"
                elif status == "corners-only" and not result.get("results"):
                    text = "顶层角块已经完成啦，无需 CMLL 公式~"
                else:
                    text = "没找到合适的公式呢，换张照片试试吧~"
                yield event.plain_result(text).use_t2i(False)
        finally:
            event.stop_event()

    async def _send_summary(self, event: AstrMessageEvent, text: str) -> str | None:
        """OneBot 保留发送回执，查询标识仅存在于内部缓存。"""
        if event.get_platform_name() != "aiocqhttp":
            return None
        group = event.get_group_id()
        if group:
            receipt = await event.bot.call_action(
                "send_group_msg",
                self_id=event.get_self_id(),
                group_id=int(group),
                message=[{"type": "text", "data": {"text": text}}],
            )
        else:
            receipt = await event.bot.call_action(
                "send_private_msg",
                self_id=event.get_self_id(),
                user_id=int(event.get_sender_id()),
                message=[{"type": "text", "data": {"text": text}}],
            )
        if not isinstance(receipt, dict) or receipt.get("message_id") is None:
            raise PhotoError("unavailable")
        return str(receipt["message_id"])

    async def handle_follow_up(self, event: AstrMessageEvent):
        quoted = quoted_query(event)
        if not quoted:
            return
        event.should_call_llm(False)
        try:
            query = self.cache.resolve(query_scope(event), str(quoted[0].id), quoted[1])
            if query is None:
                yield event.plain_result(
                    "这条结果已过期啦，请重新引用图片查询哦~"
                ).use_t2i(False)
                return
            number = int(photo_command_text(event))
            if not 1 <= number <= len(query.categories):
                yield event.plain_result(
                    f"请输入 1 到 {len(query.categories)} 的编号哦~"
                ).use_t2i(False)
                return
            for page in format_alternatives(query.categories[number - 1]):
                yield event.plain_result(page).use_t2i(False)
        finally:
            event.stop_event()
