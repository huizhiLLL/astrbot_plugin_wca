from __future__ import annotations

import asyncio
import re
import time
from collections import OrderedDict

import astrbot.api.message_components as Comp
from astrbot.api import logger
from astrbot.api.event import filter

from ..core.wca_person_lookup import WCAPersonLookupService
from .wca_photo import photo_command_text, query_scope

HEADING = "找到了多个匹配的选手，请使用 WCAID 或引用该消息发送序号选择："


def quoted_selection(event):
    for part in event.get_messages():
        if not isinstance(part, Comp.Reply) or str(part.sender_id) != str(event.get_self_id()):
            continue
        text = part.message_str or "\n".join(
            item.text for item in (part.chain or []) if isinstance(item, Comp.Plain)
        )
        if text.strip().startswith(HEADING + "\n"):
            return part, text.strip()
    return None


class WCASelectionFilter(filter.CustomFilter):
    def filter(self, event, cfg):
        return bool(re.fullmatch(r"[0-9]{1,3}", photo_command_text(event)) and quoted_selection(event))


class WCASelectionService:
    def __init__(self):
        self.items = OrderedDict()

    async def send(self, event, lookup, persons, usage, command):
        persons = lookup.sort_persons(persons)
        text = lookup.format_multiple_persons_prompt(persons, usage, intro=HEADING + "\n")
        text = text.removesuffix("\n\n使用方法: " + usage)
        try:
            group = event.get_group_id()
            kwargs = {"self_id": event.get_self_id(), "message": [{"type": "text", "data": {"text": text}}]}
            if group:
                kwargs["group_id"] = int(group)
                action = "send_group_msg"
            else:
                kwargs["user_id"] = int(event.get_sender_id())
                action = "send_private_msg"
            receipt = await asyncio.wait_for(event.bot.call_action(action, **kwargs), 15)
            if not isinstance(receipt, dict) or receipt.get("message_id") is None:
                raise ValueError("missing message ID")
            now = time.monotonic()
            self.items = OrderedDict((key, value) for key, value in self.items.items() if value[0] > now)
            while len(self.items) >= 100:
                self.items.popitem(last=False)
            key = (query_scope(event), str(receipt["message_id"]))
            self.items[key] = (now + 1800, text, persons[:10], command)
            return None
        except Exception as exc:
            logger.warning(f"发送选手列表失败: {exc}")
            return event.plain_result(text.replace(HEADING, "找到了多个匹配的选手，请使用 WCAID 查询：", 1)).use_t2i(False)

    def resolve(self, event):
        quoted = quoted_selection(event)
        if not quoted:
            return None, None, None
        item = self.items.get((query_scope(event), str(quoted[0].id)))
        if not item or item[0] <= time.monotonic() or item[1] != quoted[1]:
            return None, None, "这条选手列表已过期啦，请重新查询哦~"
        number = int(photo_command_text(event))
        if not 1 <= number <= len(item[2]):
            return None, None, f"请输入 1 到 {len(item[2])} 的编号哦~"
        return item[2][number - 1], item[3], None
