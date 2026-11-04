from __future__ import annotations

import asyncio
import json
import logging
import time
from pathlib import Path

import aiohttp

logger = logging.getLogger(__name__)
CATALOG_SETS = ("pll", "oll", "cmll", "coll", "ell", "zbll", "ollcp", "1lll", "oh-cmll")
CATALOG_LIMIT = 12 * 1024 * 1024
SNAPSHOT_PATH = Path(__file__).resolve().parents[1] / "assets/photo_catalogs.json"


def valid_catalog(value: object, slug: str) -> bool:
    if (
        not isinstance(value, dict)
        or value.get("puzzle") != "3x3"
        or value.get("set") != slug
    ):
        return False
    cases = value.get("cases")
    if not isinstance(cases, list) or not cases or len(cases) > 10000:
        return False
    for case in cases:
        if not isinstance(case, dict) or not isinstance(case.get("name"), str):
            return False
        groups = case.get("algs")
        if not isinstance(groups, list) or not groups:
            return False
        for group in groups:
            if not isinstance(group, list) or len(group) > 2000:
                return False
            for entry in group:
                if not isinstance(entry, dict) or not isinstance(entry.get("alg"), str):
                    return False
                if len(entry["alg"]) > 4096:
                    return False
    return True


class PhotoCatalogStore:
    """随插件附带可用快照；后台完整更新成功后才原子替换缓存。"""

    def __init__(self, data_dir: Path):
        self.path = data_dir / "photo_catalogs.json"
        self._checked = False
        self._use_cache = False
        self._next_refresh = 0.0
        self._task: asyncio.Task | None = None
        self._closed = False

    async def catalog_path(self) -> Path:
        if not self._checked:
            self._use_cache = await asyncio.to_thread(self._valid_cache)
            self._checked = True
        return self.path if self._use_cache else SNAPSHOT_PATH

    def _valid_cache(self) -> bool:
        try:
            if self.path.stat().st_size > CATALOG_LIMIT:
                return False
            value = json.loads(self.path.read_bytes())
            valid = isinstance(value, dict) and all(
                valid_catalog(value.get(s), s) for s in CATALOG_SETS
            )
            if valid:
                self._next_refresh = max(0, self.path.stat().st_mtime + 86400)
            return valid
        except (OSError, ValueError):
            return False

    def schedule_refresh(self) -> None:
        if (
            self._closed
            or time.time() < self._next_refresh
            or (self._task and not self._task.done())
        ):
            return
        self._next_refresh = time.time() + 3600
        self._task = asyncio.create_task(self._refresh())

    async def _refresh(self) -> None:
        try:
            timeout = aiohttp.ClientTimeout(total=30)
            semaphore = asyncio.Semaphore(2)
            async with aiohttp.ClientSession(timeout=timeout) as session:

                async def fetch(slug: str) -> tuple[str, dict]:
                    async with semaphore:
                        url = f"https://api.cuberoot.me/v1/alg/sets/3x3/{slug}"
                        async with session.get(url, allow_redirects=False) as response:
                            response.raise_for_status()
                            chunks = bytearray()
                            async for chunk in response.content.iter_chunked(65536):
                                chunks.extend(chunk)
                                if len(chunks) > CATALOG_LIMIT:
                                    raise ValueError("catalog_too_large")
                            value = json.loads(chunks)
                            if not valid_catalog(value, slug):
                                raise ValueError("invalid_catalog")
                            return slug, value

                tasks = [asyncio.create_task(fetch(slug)) for slug in CATALOG_SETS]
                try:
                    pairs = await asyncio.gather(*tasks)
                finally:
                    for task in tasks:
                        if not task.done():
                            task.cancel()
                    await asyncio.gather(*tasks, return_exceptions=True)
            payload = json.dumps(
                dict(pairs), ensure_ascii=False, separators=(",", ":")
            ).encode()
            if len(payload) > CATALOG_LIMIT:
                raise ValueError("catalog_too_large")
            await asyncio.to_thread(self._save, payload)
            self._use_cache = True
            self._next_refresh = time.time() + 86400
        except (aiohttp.ClientError, TimeoutError, ValueError, OSError) as error:
            logger.warning(
                "拍照公式库更新失败，继续使用已有快照：%s", type(error).__name__
            )

    def _save(self, payload: bytes) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        pending = self.path.with_suffix(".tmp")
        try:
            pending.write_bytes(payload)
            pending.replace(self.path)
        finally:
            pending.unlink(missing_ok=True)

    async def close(self) -> None:
        self._closed = True
        if self._task and not self._task.done():
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
