"""在独立进程中解码图片，输出原尺寸 RGBA；缩图仍由原识别内核完成。"""

import io
import json
import sys
import warnings
from pathlib import Path

from PIL import Image, ImageCms, ImageOps

MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 16_000_000


def decode(source: Path, target: Path) -> dict[str, int]:
    if not 0 < source.stat().st_size <= MAX_BYTES:
        raise ValueError("image_too_large")
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(source) as original:
            width, height = original.size
            if (
                original.format not in {"JPEG", "PNG", "WEBP"}
                or getattr(original, "n_frames", 1) != 1
                or min(width, height) < 32
            ):
                raise ValueError("invalid_image")
            if max(width, height) > 4096 or width * height > MAX_PIXELS:
                raise ValueError("image_too_large")
            image = ImageOps.exif_transpose(original)
            profile = original.info.get("icc_profile")
        try:
            if profile:
                corrected = ImageCms.profileToProfile(
                    image,
                    ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                    ImageCms.createProfile("sRGB"),
                    outputMode="RGBA",
                )
            else:
                corrected = image.convert("RGBA")
        finally:
            image.close()
        try:
            target.write_bytes(corrected.tobytes())
            return {"width": corrected.width, "height": corrected.height}
        finally:
            corrected.close()


def main() -> None:
    try:
        if sys.platform == "linux":
            import os
            import resource

            os.nice(10)
            resource.setrlimit(resource.RLIMIT_AS, (320 * 1024 * 1024,) * 2)
            resource.setrlimit(resource.RLIMIT_CPU, (20, 20))
        result = decode(Path(sys.argv[1]), Path(sys.argv[2]))
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        result = {"error": "image_too_large"}
    except Exception as error:
        code = str(error)
        result = {"error": code if code == "image_too_large" else "invalid_image"}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
