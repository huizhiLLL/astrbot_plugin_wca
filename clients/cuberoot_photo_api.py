from __future__ import annotations

import asyncio
import io
import json
import warnings

import aiohttp
from PIL import Image, ImageCms, ImageOps

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_UPLOAD_BYTES = 1024 * 1024
MAX_PIXELS = 16_000_000
MAX_RESPONSE_BYTES = 2 * 1024 * 1024


class PhotoError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _sniff_mime(data: bytes) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _to_rgb(image: Image.Image, profile: bytes | None) -> Image.Image:
    if profile:
        converted = ImageCms.profileToProfile(
            image,
            ImageCms.ImageCmsProfile(io.BytesIO(profile)),
            ImageCms.createProfile("sRGB"),
            outputMode="RGBA",
        )
    else:
        converted = image.convert("RGBA")
    try:
        alpha = converted.getchannel("A")
        if alpha.getextrema()[0] < 255:
            background = Image.new("RGB", converted.size, (255, 255, 255))
            background.paste(converted, mask=alpha)
            return background
        return converted.convert("RGB")
    finally:
        converted.close()


def prepare_image(data: bytes) -> tuple[bytes, str]:
    if not 0 < len(data) <= MAX_IMAGE_BYTES:
        raise PhotoError("image_too_large")
    mime = _sniff_mime(data)
    try:
        Image.MAX_IMAGE_PIXELS = MAX_PIXELS
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as original:
                if (
                    original.format not in {"JPEG", "PNG", "WEBP"}
                    or getattr(original, "n_frames", 1) != 1
                    or min(original.size) < 32
                ):
                    raise PhotoError("invalid_image")
                width, height = original.size
                if max(width, height) > 4096 or width * height > MAX_PIXELS:
                    raise PhotoError("image_too_large")
                if mime is not None and len(data) <= MAX_UPLOAD_BYTES:
                    return data, mime
                image = ImageOps.exif_transpose(original)
                profile = original.info.get("icc_profile")
            try:
                converted = _to_rgb(image, profile)
            finally:
                image.close()
    except PhotoError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise PhotoError("image_too_large") from None
    except (OSError, ValueError):
        raise PhotoError("invalid_image") from None

    try:
        image = converted
        while True:
            buffer = io.BytesIO()
            image.save(buffer, format="JPEG", quality=85, optimize=True)
            payload = buffer.getvalue()
            if len(payload) <= MAX_UPLOAD_BYTES:
                return payload, "image/jpeg"
            if min(image.size) <= 32:
                raise PhotoError("image_too_large")
            image = image.resize(
                (
                    max(1, int(image.width * 0.8)),
                    max(1, int(image.height * 0.8)),
                ),
                Image.Resampling.LANCZOS,
            )
    finally:
        converted.close()


class CubeRootPhotoAPIClient:
    URL = "https://api.cuberoot.me/v1/alg/photo"
    REQUEST_TIMEOUT = 20.0

    async def recognize(self, image: bytes) -> dict:
        payload, content_type = await asyncio.to_thread(prepare_image, image)
        timeout = aiohttp.ClientTimeout(total=self.REQUEST_TIMEOUT)
        try:
            async with aiohttp.ClientSession(timeout=timeout) as session:
                async with session.post(
                    self.URL,
                    data=payload,
                    headers={"Content-Type": content_type},
                    allow_redirects=False,
                ) as response:
                    if response.status != 200:
                        raise PhotoError(await self._error_code(response))
                    chunks = bytearray()
                    async for chunk in response.content.iter_chunked(65536):
                        chunks.extend(chunk)
                        if len(chunks) > MAX_RESPONSE_BYTES:
                            raise PhotoError("unavailable")
        except PhotoError:
            raise
        except TimeoutError:
            raise PhotoError("timeout") from None
        except aiohttp.ClientError:
            raise PhotoError("unavailable") from None
        try:
            result = json.loads(chunks)
        except (ValueError, UnicodeDecodeError):
            raise PhotoError("unavailable") from None
        if not isinstance(result, dict):
            raise PhotoError("unavailable")
        error = result.get("error")
        if error:
            raise PhotoError(
                error if error in {"invalid_image", "image_too_large"} else "unavailable"
            )
        return result

    @staticmethod
    async def _error_code(response) -> str:
        if response.status == 413:
            return "image_too_large"
        if response.status == 429:
            return "rate_limited"
        if response.status in (400, 415):
            try:
                body = await response.json(content_type=None)
            except (ValueError, aiohttp.ContentTypeError):
                body = None
            if isinstance(body, dict) and body.get("error") == "image_too_large":
                return "image_too_large"
            return "invalid_image"
        return "unavailable"
