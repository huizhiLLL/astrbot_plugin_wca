from __future__ import annotations

import asyncio
import json
import shutil
import sys
import tempfile
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parents[1]
MAX_IMAGE_BYTES = 8 * 1024 * 1024


class PhotoError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class PhotoRunner:
    """每次查询启动有截止时间的解码和计算子进程，不占用主事件循环。"""

    def __init__(self, data_dir: Path, node_path: str = "node"):
        self.temp_dir = data_dir / "photo_temp"
        self.node_path = node_path.strip() or "node"
        self._processes: set[asyncio.subprocess.Process] = set()
        self._node: str | None = None
        self._closed = False

    async def _run(
        self, *args: str, payload: bytes | None = None, timeout: float = 20
    ) -> dict:
        process = await self._spawn(
            *args,
            stdin=asyncio.subprocess.PIPE if payload is not None else None,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        try:

            async def communicate():
                if payload is not None:
                    process.stdin.write(payload)
                    await process.stdin.drain()
                    process.stdin.close()
                chunks = bytearray()
                while chunk := await process.stdout.read(65536):
                    chunks.extend(chunk)
                    if len(chunks) > 2 * 1024 * 1024:
                        raise PhotoError("unavailable")
                await process.wait()
                return bytes(chunks)

            stdout = await asyncio.wait_for(communicate(), timeout)
            try:
                result = json.loads(stdout)
            except (ValueError, UnicodeDecodeError) as error:
                raise PhotoError("unavailable") from error
            if not isinstance(result, dict):
                raise PhotoError("unavailable")
            if result.get("error"):
                raise PhotoError(result["error"])
            if process.returncode:
                raise PhotoError("unavailable")
            return result
        except TimeoutError as error:
            raise PhotoError("timeout") from error
        finally:
            await self._reap(process)

    async def _spawn(self, *args, **kwargs):
        if self._closed:
            raise PhotoError("unavailable")
        try:
            process = await asyncio.create_subprocess_exec(*args, **kwargs)
        except OSError as error:
            raise PhotoError("unavailable") from error
        self._processes.add(process)
        if self._closed:
            await self._reap(process)
            raise PhotoError("unavailable")
        return process

    async def _reap(self, process):
        if process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
        await process.wait()
        self._processes.discard(process)

    async def _resolve_node(self) -> str:
        if self._node:
            return self._node
        node = shutil.which(self.node_path)
        if not node:
            raise PhotoError("node_missing")
        process = await self._spawn(
            node,
            "--version",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            output, _ = await asyncio.wait_for(process.communicate(), 5)
            if (
                process.returncode
                or int(output.decode().strip().lstrip("v").split(".")[0]) < 22
            ):
                raise PhotoError("node_missing")
        except (ValueError, OSError, TimeoutError) as error:
            raise PhotoError("node_missing") from error
        finally:
            await self._reap(process)
        self._node = node
        return node

    async def analyze(self, image: bytes, catalog_path: Path) -> dict:
        if self._closed:
            raise PhotoError("unavailable")
        if not 0 < len(image) <= MAX_IMAGE_BYTES:
            raise PhotoError("image_too_large")
        node = await self._resolve_node()
        self.temp_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(
            prefix="query-", dir=self.temp_dir
        ) as directory:
            source = Path(directory) / "input.image"
            pixels = Path(directory) / "pixels.rgba"
            await asyncio.to_thread(source.write_bytes, image)
            decoded = await self._run(
                sys.executable,
                str(PLUGIN_ROOT / "photo_runtime/decode_image.py"),
                str(source),
                str(pixels),
                timeout=10,
            )
            if not all(
                isinstance(decoded.get(key), int) for key in ("width", "height")
            ):
                raise PhotoError("unavailable")
            request = json.dumps(
                {
                    **decoded,
                    "imagePath": str(pixels),
                    "catalogPath": str(catalog_path),
                }
            ).encode()
            return await self._run(
                node,
                "--max-old-space-size=96",
                str(PLUGIN_ROOT / "photo_runtime/worker.cjs"),
                payload=request,
            )

    async def close(self) -> None:
        self._closed = True
        await asyncio.gather(
            *(self._reap(p) for p in list(self._processes)), return_exceptions=True
        )
