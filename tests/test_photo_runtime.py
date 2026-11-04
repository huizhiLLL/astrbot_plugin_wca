import asyncio
import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from helpers import ROOT, module
from PIL import Image

runner_module = module("core.photo_runner")
catalog_module = module("clients.photo_catalogs")
EXPECTED = json.loads((ROOT / "tests/fixtures/expected.json").read_bytes())


class RuntimeTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.runner = runner_module.PhotoRunner(Path(self.temp.name))

    async def asyncTearDown(self):
        await self.runner.close()
        self.temp.cleanup()

    async def test_png_to_verified_ordered_formulas(self):
        categories = {
            "pll": ["pll", "cmll"],
            "oll": ["oll", "cmll", "ollcp", "1lll"],
            "cross": ["oll", "cmll", "coll", "zbll"],
        }
        for kind, sets in categories.items():
            with self.subTest(kind=kind):
                result = await self.runner.analyze(
                    (ROOT / f"tests/fixtures/{kind}.png").read_bytes(),
                    catalog_module.SNAPSHOT_PATH,
                )
                self.assertEqual(result["status"], "ok")
                self.assertEqual(
                    result["recognition"]["candidates"][0]["facelet"],
                    EXPECTED["states"][kind],
                )
                self.assertEqual([item["set"] for item in result["results"]], sets)
                self.assertTrue(
                    all(item["status"] == "found" for item in result["results"])
                )
                for item in result["results"]:
                    self.assertTrue(item["match"]["alg"])
                    self.assertTrue(
                        item["match"]["href"].startswith(f"/alg/3x3/{item['set']}")
                    )
                    self.assertIsInstance(item["alternatives"], list)
                self.assertEqual(list(self.runner.temp_dir.iterdir()), [])

    async def test_blank_photo_has_no_invented_grid_or_formulas(self):
        buffer = io.BytesIO()
        Image.new("RGB", (320, 240), "#bbb").save(buffer, format="PNG")
        result = await self.runner.analyze(
            buffer.getvalue(), catalog_module.SNAPSHOT_PATH
        )
        self.assertEqual(result["status"], "no-grid")
        self.assertEqual(result["results"], [])

    async def test_invalid_image_is_rejected_and_files_are_cleaned(self):
        with self.assertRaises(runner_module.PhotoError) as error:
            await self.runner.analyze(b"not an image", catalog_module.SNAPSHOT_PATH)
        self.assertEqual(error.exception.code, "invalid_image")
        self.assertEqual(list(self.runner.temp_dir.iterdir()), [])

    async def test_oversize_dimensions_are_rejected_before_decode(self):
        buffer = io.BytesIO()
        Image.new("RGB", (4097, 32)).save(buffer, format="PNG")
        with self.assertRaises(runner_module.PhotoError) as error:
            await self.runner.analyze(buffer.getvalue(), catalog_module.SNAPSHOT_PATH)
        self.assertEqual(error.exception.code, "image_too_large")

    async def test_missing_node_does_not_start_decoder(self):
        self.runner.node_path = "missing-wca-photo-node-command"
        with self.assertRaises(runner_module.PhotoError) as error:
            await self.runner.analyze(b"picture", catalog_module.SNAPSHOT_PATH)
        self.assertEqual(error.exception.code, "node_missing")
        self.assertFalse(self.runner.temp_dir.exists())

    async def test_timeout_reaps_the_child_process(self):
        import sys

        with self.assertRaises(runner_module.PhotoError) as error:
            await self.runner._run(
                sys.executable, "-c", "import time; time.sleep(10)", timeout=0.1
            )
        self.assertEqual(error.exception.code, "timeout")
        self.assertFalse(self.runner._processes)

    async def test_cancel_reaps_the_child_process(self):
        import sys

        started = asyncio.Event()
        real_spawn = self.runner._spawn

        async def spawn(*args, **kwargs):
            process = await real_spawn(*args, **kwargs)
            started.set()
            return process

        with patch.object(self.runner, "_spawn", spawn):
            task = asyncio.create_task(
                self.runner._run(sys.executable, "-c", "import time; time.sleep(10)")
            )
            await started.wait()
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        self.assertFalse(self.runner._processes)

    async def test_close_during_spawn_reaps_new_process(self):
        import sys

        real_spawn = asyncio.create_subprocess_exec
        started, resume = asyncio.Event(), asyncio.Event()
        children = []

        async def delayed_spawn(*args, **kwargs):
            started.set()
            await resume.wait()
            process = await real_spawn(*args, **kwargs)
            children.append(process)
            return process

        for probe in (False, True):
            self.runner._closed = False
            self.runner._node = None
            started.clear()
            resume.clear()
            with patch.object(asyncio, "create_subprocess_exec", delayed_spawn):
                task = asyncio.create_task(
                    self.runner._resolve_node()
                    if probe
                    else self.runner._run(
                        sys.executable, "-c", "import time; time.sleep(10)"
                    )
                )
                await started.wait()
                await self.runner.close()
                resume.set()
                with self.assertRaises(runner_module.PhotoError):
                    await task
            self.assertIsNotNone(children[-1].returncode)
            self.assertFalse(self.runner._processes)

    async def test_excessive_worker_output_is_rejected(self):
        import sys

        with self.assertRaises(runner_module.PhotoError):
            await self.runner._run(
                sys.executable, "-c", "import sys; sys.stdout.write('x' * 3000000)"
            )
        self.assertFalse(self.runner._processes)


class SnapshotTests(unittest.TestCase):
    def test_shipped_catalogs_are_complete_and_match_manifest(self):
        raw = catalog_module.SNAPSHOT_PATH.read_bytes()
        manifest = json.loads(
            (ROOT / "assets/photo_catalogs_manifest.json").read_bytes()
        )
        self.assertEqual(hashlib.sha256(raw).hexdigest(), manifest["sha256"])
        catalogs = json.loads(raw)
        for slug in catalog_module.CATALOG_SETS:
            self.assertTrue(catalog_module.valid_catalog(catalogs[slug], slug), slug)
            self.assertEqual(
                len(catalogs[slug]["cases"]), manifest["catalogs"][slug]["cases"]
            )

    def test_worker_sources_match_committed_checksums(self):
        sources = json.loads((ROOT / "photo_runtime/sources.json").read_bytes())
        self.assertGreater(len(sources), 10)
        for file, digest in sources.items():
            self.assertEqual(
                hashlib.sha256((ROOT / file).read_bytes()).hexdigest(), digest, file
            )
