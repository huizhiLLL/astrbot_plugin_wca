import asyncio
import hashlib
import json
import os
from pathlib import Path

import astrbot.api.message_components as Comp
from astrbot.api import logger
from astrbot.api.event import AstrMessageEvent
from astrbot.api.star import Context, StarTools

from ..core.pillow_cards import HELP_CARD_RENDER_VERSION, render_cube_help_card
from ..core.reaction_feedback import CommandReactionFeedback


class WCACubeHelpService:
    def __init__(
        self,
        context: Context,
        reaction_feedback: CommandReactionFeedback,
        cache_dir: Path | None = None,
    ):
        self.context = context
        self.reaction_feedback = reaction_feedback
        self.cache_dir = cache_dir or (
            StarTools.get_data_dir("astrbot_plugin_wca") / "cache"
        )
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._cached_key: str | None = None
        self._cached_image: bytes | None = None

    async def handle(self, event: AstrMessageEvent):
        event.should_call_llm(True)
        commands_data = prepare_cube_help_data()
        try:
            await self.reaction_feedback.send_processing_reaction(event)
            image_bytes = await asyncio.to_thread(
                self._load_or_render, commands_data
            )
        except Exception as render_err:
            logger.error(f"cube帮助 图片渲染失败: {render_err}")
            help_text = format_cube_help_text(commands_data)
            yield event.plain_result(help_text).use_t2i(False)
            return

        logger.warning(
            f"cube帮助 准备发送图片: size={len(image_bytes)} bytes"
        )
        try:
            await event.send(event.chain_result([Comp.Image.fromBytes(image_bytes)]))
        except Exception as send_err:
            logger.warning(f"cube帮助 图片发送回执异常: {send_err}")
            return

    def _load_or_render(self, data: dict[str, object]) -> bytes:
        key = _help_cache_key(data)
        if self._cached_key == key and self._cached_image:
            return self._cached_image
        cache_path = self.cache_dir / f"cube_help_{key}.png"
        image_bytes = _read_cache_file(cache_path)
        if image_bytes is None:
            image_bytes = render_cube_help_card(data)
            _write_cache_file(cache_path, image_bytes)
        self._cached_key = key
        self._cached_image = image_bytes
        return image_bytes


def _help_cache_key(data: dict[str, object]) -> str:
    payload = json.dumps(
        data, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    )
    digest = hashlib.sha256(
        f"{HELP_CARD_RENDER_VERSION}:{payload}".encode("utf-8")
    ).hexdigest()
    return digest[:16]


def _read_cache_file(path: Path) -> bytes | None:
    try:
        content = path.read_bytes()
    except OSError:
        return None
    return content or None


def _write_cache_file(path: Path, content: bytes) -> None:
    temp_path = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        temp_path.write_bytes(content)
        os.replace(temp_path, path)
    except OSError as error:
        logger.warning(f"cube帮助 缓存写入失败: {error}")
        try:
            temp_path.unlink(missing_ok=True)
        except OSError:
            pass
        return
    for stale in path.parent.glob("cube_help_*.png"):
        if stale == path:
            continue
        try:
            stale.unlink()
        except OSError:
            continue


def prepare_cube_help_data() -> dict[str, object]:
    return {
        "title": "Cube 命令帮助",
        "subtitle": "WCA 与 one 相关命令一览",
        "commands": [
            {"name": "公式", "desc": "引用魔方照片查公式，引用结果发编号看更多", "example": "引用图片发送 公式"},
            {"name": "/wca", "desc": "查询 WCA 个人成绩", "example": "/wca 李华 或 /wca @某人"},
            {"name": "/wca参赛", "desc": "查询选手已公示的 WCA 参赛记录", "example": "/wca参赛 2009ZEMD01"},
            {"name": "/wcalive", "desc": "查询包含近期未公示成绩的 WCA 个人成绩", "example": "/wcalive 李华 或 /wcalive @某人"},
            {"name": "/one", "desc": "查询 one 平台个人成绩", "example": "/one 李华 或 /one 1234"},
            {"name": "/wca绑定", "desc": "绑定你的 WCAID 到 QQ", "example": "/wca绑定 2026LIHU01"},
            {"name": "/one绑定", "desc": "绑定你的 oneID 到 QQ", "example": "/one绑定 1234"},
            {"name": "/wcapic", "desc": "生成 WCA 个人纪录图片", "example": "/wcapic 或 /wcapic @某人"},
            {"name": "/wcapk", "desc": "WCA 成绩 PK", "example": "/wcapk @某人 或 /wcapk @甲 @乙"},
            {"name": "/onepk", "desc": "one 成绩 PK", "example": "/onepk @某人 或 /onepk @甲 @乙"},
            {"name": "/pktwo", "desc": "同一选手的 WCA / one 双平台 PK", "example": "/pktwo 李华 或 /pktwo 2026LIHU01 1234"},
            {"name": "/pr", "desc": "双平台 PR 查询", "example": "/pr 或 /pr @某人"},
            {"name": "/prpk", "desc": "双平台 PR PK 对比", "example": "/prpk @某人 或 /prpk @甲 @乙"},
            {"name": "/近期比赛", "desc": "查询近期赛事", "example": "/近期比赛"},
            {"name": "/魔友", "desc": "查同场参赛最多的 10 位魔友", "example": "/魔友 或 /魔友 2017KUBO01"},
            {"name": "/宿敌", "desc": "查询 WCA 宿敌", "example": "/宿敌 或 /宿敌 @某人"},
            {"name": "/宿敌ls", "desc": "生成宿敌选手列表图", "example": "/宿敌ls 或 /宿敌ls @某人"},
            {"name": "/版本", "desc": "查询宿敌数据库版本日期", "example": "/版本"},
        ],
    }


def format_cube_help_text(data: dict[str, object]) -> str:
    lines = [str(data.get("title", "命令帮助")), str(data.get("subtitle", "")), ""]
    for cmd in data.get("commands", []):
        if not isinstance(cmd, dict):
            continue
        lines.append(f"{cmd.get('name')} - {cmd.get('desc')}")
        lines.append(f"  例: {cmd.get('example')}")
        lines.append("")
    return "\n".join(lines)
