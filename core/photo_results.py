from __future__ import annotations

import secrets
import time
from collections import OrderedDict
from dataclasses import dataclass

PHOTO_SETS = ("pll", "oll", "cmll", "coll", "ell", "zbll", "ollcp", "1lll")
SUMMARY_FOOTER = "引用该消息发送编号，查看更多"


def matched_categories(result: dict) -> list[dict]:
    by_set = {
        item.get("set"): item
        for item in result.get("results", [])
        if item.get("status") == "found" and item.get("match")
    }
    return [by_set[slug] for slug in PHOTO_SETS if slug in by_set]


@dataclass
class PhotoQuery:
    scope: tuple[str, ...]
    result: dict
    categories: list[dict]
    expires: float
    summary: str
    message_id: str | None


class PhotoResultCache:
    def __init__(self, ttl: float = 1800, capacity: int = 100):
        self.ttl = ttl
        self.capacity = capacity
        self._items: OrderedDict[str, PhotoQuery] = OrderedDict()

    def put(
        self, scope: tuple[str, ...], result: dict, message_id: str | None = None
    ) -> str:
        now = time.monotonic()
        for token in list(self._items):
            if self._items[token].expires <= now:
                del self._items[token]
        while len(self._items) >= self.capacity:
            self._items.popitem(last=False)
        token = secrets.token_hex(6)
        self._items[token] = PhotoQuery(
            scope,
            result,
            matched_categories(result),
            now + self.ttl,
            format_summary(result),
            message_id,
        )
        return token

    def get(self, scope: tuple[str, ...], token: str) -> PhotoQuery | None:
        query = self._items.get(token)
        if not query or query.scope != scope:
            return None
        if query.expires <= time.monotonic():
            del self._items[token]
            return None
        return query

    def resolve(
        self, scope: tuple[str, ...], message_id: str, summary: str
    ) -> PhotoQuery | None:
        """只按平台消息 ID 关联，避免相同正文的旧消息串到新查询。"""
        for token in list(self._items):
            query = self.get(scope, token)
            if query is None or query.summary != summary:
                continue
            if query.message_id is not None and query.message_id == message_id:
                return query
        return None


def format_summary(result: dict) -> str:
    lines = []
    for number, category in enumerate(matched_categories(result), 1):
        match = category["match"]
        lines.extend(
            ["", f"{number}. {category['set'].upper()} · {match['name']}", match["alg"]]
        )
    for item in result.get("results", []):
        if item.get("status") == "error":
            lines.append(f"\n{item['set'].upper()}：公式库暂时用不了呢~")
        elif item.get("status") == "missing":
            lines.append(f"\n{item['set'].upper()}：暂时没找到公式哦~")
    lines.extend(["", SUMMARY_FOOTER])
    return "\n".join(lines).strip()


def format_alternatives(category: dict, max_chars: int = 2800) -> list[str]:
    match = category["match"]
    alternatives = category.get("alternatives") or []
    heading = f"{category['set'].upper()} · {match['name']}"
    if not alternatives:
        return [f"{heading}\n\n首选：{match['alg']}\n\n没有其他公式啦~"]
    pages = []
    current = [heading, ""]
    length = sum(len(line) + 1 for line in current)
    for number, item in enumerate([match, *alternatives], 1):
        line = f"{number}. {item['alg']}"
        if length + len(line) + 1 > max_chars and len(current) > 2:
            pages.append("\n".join(current))
            current = [heading + "（续）", ""]
            length = sum(len(value) + 1 for value in current)
        current.append(line)
        length += len(line) + 1
    pages.append("\n".join(current))
    return pages
