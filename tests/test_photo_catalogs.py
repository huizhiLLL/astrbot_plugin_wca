import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import aiohttp
from helpers import module

catalogs = module("clients.photo_catalogs")


class CatalogTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = catalogs.PhotoCatalogStore(Path(self.temp.name))

    async def asyncTearDown(self):
        await self.store.close()
        self.temp.cleanup()

    async def test_fresh_install_uses_shipped_snapshot_without_network(self):
        with patch.object(
            catalogs.aiohttp, "ClientSession", side_effect=AssertionError("network")
        ):
            self.assertEqual(await self.store.catalog_path(), catalogs.SNAPSHOT_PATH)

    async def test_corrupt_cache_falls_back_without_deleting_it(self):
        self.store.path.write_text("broken", encoding="utf-8")
        self.assertEqual(await self.store.catalog_path(), catalogs.SNAPSHOT_PATH)
        self.assertEqual(self.store.path.read_text(), "broken")

    async def test_network_failure_preserves_working_cache(self):
        raw = catalogs.SNAPSHOT_PATH.read_bytes()
        self.store.path.write_bytes(raw)
        self.assertEqual(await self.store.catalog_path(), self.store.path)
        with patch.object(
            catalogs.aiohttp,
            "ClientSession",
            side_effect=aiohttp.ClientConnectionError(),
        ):
            await self.store._refresh()
        self.assertEqual(self.store.path.read_bytes(), raw)
        self.assertEqual(await self.store.catalog_path(), self.store.path)

    async def test_invalid_shape_is_not_accepted(self):
        values = json.loads(catalogs.SNAPSHOT_PATH.read_bytes())
        values["pll"]["cases"][0]["algs"][0][0]["alg"] = 123
        self.assertFalse(catalogs.valid_catalog(values["pll"], "pll"))
        self.store.path.write_text(json.dumps(values), encoding="utf-8")
        self.assertEqual(await self.store.catalog_path(), catalogs.SNAPSHOT_PATH)

    async def test_successful_refresh_replaces_all_sets_and_keeps_order(self):
        values = json.loads(catalogs.SNAPSHOT_PATH.read_bytes())

        class Content:
            def __init__(self, slug):
                self.raw = json.dumps(values[slug]).encode()

            async def iter_chunked(self, size):
                for index in range(0, len(self.raw), size):
                    yield self.raw[index : index + size]

        class Response:
            def __init__(self, slug):
                self.content = Content(slug)

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                pass

            def raise_for_status(self):
                pass

        class Session:
            def __init__(self, *args, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                pass

            def get(self, url, **kwargs):
                return Response(url.rsplit("/", 1)[1])

        with patch.object(catalogs.aiohttp, "ClientSession", Session):
            await self.store._refresh()
        self.assertEqual(await self.store.catalog_path(), self.store.path)
        self.assertEqual(json.loads(self.store.path.read_bytes()), values)
        self.assertFalse(self.store.path.with_suffix(".tmp").exists())
