import io
import json
import unittest
from unittest.mock import patch

from PIL import Image

from helpers import module

api = module("clients.cuberoot_photo_api")


def png_bytes(size=(32, 32), noise=False):
    image = Image.effect_noise(size, 100).convert("RGB") if noise else Image.new(
        "RGB", size, (120, 120, 120)
    )
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


class FakeContent:
    def __init__(self, chunks):
        self.chunks = chunks

    async def iter_chunked(self, size):
        for chunk in self.chunks:
            yield chunk


class FakeResponse:
    def __init__(self, status=200, body=b"", chunks=None):
        self.status = status
        self.body = body
        self.content = FakeContent(chunks if chunks is not None else [body])

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def json(self, content_type=None):
        return json.loads(self.body)


class FakeSession:
    def __init__(self, response):
        self.response = response
        self.calls = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    def post(self, url, **kwargs):
        self.calls.append((url, kwargs))
        return self.response


class ImagePreparationTests(unittest.TestCase):
    def test_small_supported_images_are_sent_unchanged(self):
        for image_format, mime in (
            ("JPEG", "image/jpeg"),
            ("PNG", "image/png"),
            ("WEBP", "image/webp"),
        ):
            with self.subTest(image_format=image_format):
                buffer = io.BytesIO()
                Image.new("RGB", (32, 32), (120, 120, 120)).save(
                    buffer, format=image_format
                )
                raw = buffer.getvalue()
                payload, content_type = api.prepare_image(raw)
                self.assertEqual(payload, raw)
                self.assertEqual(content_type, mime)

    def test_large_image_is_compressed_under_upload_limit(self):
        raw = png_bytes((320, 320), noise=True)
        with patch.object(api, "MAX_UPLOAD_BYTES", 4096):
            payload, content_type = api.prepare_image(raw)
        self.assertEqual(content_type, "image/jpeg")
        self.assertLessEqual(len(payload), 4096)
        with Image.open(io.BytesIO(payload)) as image:
            self.assertEqual(image.format, "JPEG")

    def test_invalid_and_oversize_images_are_rejected(self):
        cases = [b"not an image"]
        for size, fmt in (((16, 16), "PNG"), ((32, 32), "GIF")):
            buffer = io.BytesIO()
            Image.new("RGB", size).save(buffer, format=fmt)
            cases.append(buffer.getvalue())
        for raw in cases:
            with self.subTest(size=len(raw)):
                with self.assertRaises(api.PhotoError) as error:
                    api.prepare_image(raw)
                self.assertEqual(error.exception.code, "invalid_image")

        buffer = io.BytesIO()
        Image.new("RGB", (4097, 32)).save(buffer, format="PNG")
        with self.assertRaises(api.PhotoError) as error:
            api.prepare_image(buffer.getvalue())
        self.assertEqual(error.exception.code, "image_too_large")
        with self.assertRaises(api.PhotoError) as error:
            api.prepare_image(b"x" * (api.MAX_IMAGE_BYTES + 1))
        self.assertEqual(error.exception.code, "image_too_large")


class RequestTests(unittest.IsolatedAsyncioTestCase):
    async def test_posts_raw_image_with_content_type(self):
        raw = png_bytes()
        body = json.dumps({"status": "ok", "results": []}).encode()
        session = FakeSession(FakeResponse(200, body))
        with patch.object(api.aiohttp, "ClientSession", return_value=session):
            result = await api.CubeRootPhotoAPIClient().recognize(raw)
        self.assertEqual(result, {"status": "ok", "results": []})
        url, kwargs = session.calls[0]
        self.assertEqual(url, api.CubeRootPhotoAPIClient.URL)
        self.assertEqual(kwargs["headers"], {"Content-Type": "image/png"})
        self.assertEqual(kwargs["data"], raw)
        self.assertFalse(kwargs["allow_redirects"])

    async def test_error_statuses_map_to_codes(self):
        cases = (
            (400, {"error": "invalid_image"}, "invalid_image"),
            (415, {}, "invalid_image"),
            (413, {}, "image_too_large"),
            (429, {}, "rate_limited"),
            (500, {}, "unavailable"),
        )
        for status, body, code in cases:
            with self.subTest(status=status):
                session = FakeSession(
                    FakeResponse(status, json.dumps(body).encode())
                )
                with patch.object(api.aiohttp, "ClientSession", return_value=session):
                    with self.assertRaises(api.PhotoError) as error:
                        await api.CubeRootPhotoAPIClient().recognize(png_bytes())
                self.assertEqual(error.exception.code, code)

    async def test_bad_response_and_timeout(self):
        for body, code in (
            (b"not json", "unavailable"),
            (b"[]", "unavailable"),
            (b'{"error":"invalid_image"}', "invalid_image"),
        ):
            session = FakeSession(FakeResponse(200, body))
            with patch.object(api.aiohttp, "ClientSession", return_value=session):
                with self.assertRaises(api.PhotoError) as error:
                    await api.CubeRootPhotoAPIClient().recognize(png_bytes())
            self.assertEqual(error.exception.code, code)

        def timeout_session(*args, **kwargs):
            raise TimeoutError

        with patch.object(api.aiohttp, "ClientSession", timeout_session):
            with self.assertRaises(api.PhotoError) as error:
                await api.CubeRootPhotoAPIClient().recognize(png_bytes())
        self.assertEqual(error.exception.code, "timeout")

    async def test_response_size_is_bounded(self):
        session = FakeSession(FakeResponse(200, chunks=[b"x" * 11]))
        with patch.object(api, "MAX_RESPONSE_BYTES", 10):
            with patch.object(api.aiohttp, "ClientSession", return_value=session):
                with self.assertRaises(api.PhotoError) as error:
                    await api.CubeRootPhotoAPIClient().recognize(png_bytes())
        self.assertEqual(error.exception.code, "unavailable")
