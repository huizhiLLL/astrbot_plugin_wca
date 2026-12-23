import asyncio
import re
from time import monotonic

import aiohttp
from astrbot.api import logger


class CubingCompetitionNames:
    """Cache the public Cubing China WCA ID → Chinese title index."""

    URL = "https://api.cubing.com/competitions"
    PAGE_SIZE = 1000
    CACHE_SECONDS = 6 * 3600
    RETRY_SECONDS = 60

    def __init__(self):
        self._names: dict[str, str] = {}
        self._refresh_after = 0.0
        self._lock = asyncio.Lock()

    async def _load(self) -> dict[str, str]:
        names = {}
        skip = 0
        async with asyncio.timeout(8), aiohttp.ClientSession() as session:
            for _ in range(10):
                params = {"type": "WCA", "skip": skip, "take": self.PAGE_SIZE}
                async with session.get(self.URL, params=params) as response:
                    response.raise_for_status()
                    payload = await response.json(content_type=None)
                if not isinstance(payload, dict):
                    raise ValueError("invalid Cubing China response")
                rows, total = payload.get("data"), payload.get("total")
                if (not isinstance(rows, list) or type(total) is not int or total <= 0
                        or payload.get("skip") != skip or not rows):
                    raise ValueError("invalid Cubing China pagination")
                for row in rows:
                    if not isinstance(row, dict):
                        continue
                    cid, title = row.get("wcaCompetitionId"), row.get("nameZh")
                    if isinstance(cid, str) and cid.strip() and isinstance(title, str) and re.search(r"[\u3400-\u9fff]", title):
                        names[cid.strip().casefold()] = " ".join(title.split())
                skip += len(rows)
                if skip >= total and names:
                    return names
                if skip >= total:
                    break
        raise ValueError("incomplete Cubing China competition index")

    async def get_names(self) -> dict[str, str]:
        async with self._lock:
            if monotonic() >= self._refresh_after:
                try:
                    self._names = await self._load()
                except (aiohttp.ClientError, TimeoutError, ValueError) as exc:
                    logger.warning(f"粗饼赛事中文名更新失败，继续使用缓存或 WCA 原名：{exc}")
                    self._refresh_after = monotonic() + self.RETRY_SECONDS
                else:
                    self._refresh_after = monotonic() + self.CACHE_SECONDS
            return self._names
