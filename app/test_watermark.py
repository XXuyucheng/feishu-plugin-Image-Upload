import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from app.plan import MAX_BYTES
from app.watermark import apply_watermark


def jpeg_with_rotation(width: int, height: int) -> bytes:
    image = Image.new("RGB", (width, height), "black")
    exif = Image.Exif()
    exif[274] = 6
    output = BytesIO()
    image.save(output, format="JPEG", exif=exif.tobytes())
    return output.getvalue()


def _has_bright_pixel(image: Image.Image) -> bool:
    for y in range(image.height):
        for x in range(image.width):
            pixel = image.getpixel((x, y))
            if max(pixel[:3]) > 20:
                return True
    return False


def _has_bright_corner(image: Image.Image) -> bool:
    for y in range(image.height - 12, image.height):
        for x in range(image.width - 12, image.width):
            pixel = image.getpixel((x, y))
            if max(pixel[:3]) > 20:
                return True
    return False


def ink_bounds(image: Image.Image) -> tuple[int, int, int, int] | None:
    min_x = image.width
    min_y = image.height
    max_x = -1
    max_y = -1
    for y in range(image.height):
        for x in range(image.width):
            pixel = image.getpixel((x, y))
            if max(pixel[:3]) > 20:
                min_x = min(min_x, x)
                min_y = min(min_y, y)
                max_x = max(max_x, x)
                max_y = max(max_y, y)
    if max_y < 0:
        return None
    return min_x, min_y, max_x, max_y


def png_bytes(width: int, height: int, color: str) -> bytes:
    output = BytesIO()
    Image.new("RGB", (width, height), color).save(output, format="PNG")
    return output.getvalue()


class WatermarkTest(unittest.TestCase):
    def test_rotates_exif_and_paints_bottom_right(self) -> None:
        result, media = apply_watermark(
            jpeg_with_rotation(40, 20),
            filename="phone.jpg",
            text="W",
            opacity=1,
            color="#FFFFFF",
        )
        self.assertEqual(media, "image/jpeg")
        with Image.open(BytesIO(result)) as image:
            self.assertEqual(image.size, (20, 40))
            self.assertTrue(_has_bright_corner(image))

    def test_png_keeps_png_and_changes_pixels(self) -> None:
        result, media = apply_watermark(
            png_bytes(32, 32, "black"),
            filename="mark.png",
            text="W",
            opacity=1,
            color="#FFFFFF",
        )
        self.assertEqual(media, "image/png")
        self.assertTrue(result.startswith(b"\x89PNG"))
        with Image.open(BytesIO(result)) as image:
            self.assertEqual(image.size, (32, 32))
            self.assertTrue(_has_bright_pixel(image))

    def test_rejects_pdf_and_oversized_files(self) -> None:
        with self.assertRaises(ValueError):
            apply_watermark(b"%PDF-1.4", filename="note.pdf", text="W")
        with self.assertRaises(ValueError):
            apply_watermark(b"x" * (MAX_BYTES + 1), filename="big.jpg", text="W")

    def test_chinese_text_is_visible(self) -> None:
        result, _media = apply_watermark(
            png_bytes(160, 160, "black"),
            filename="mark.png",
            text="测",
            opacity=1,
            size=48,
            color="#FFFFFF",
        )
        with Image.open(BytesIO(result)) as image:
            self.assertIsNotNone(ink_bounds(image))

    def test_larger_size_paints_a_taller_mark(self) -> None:
        def height_for(size: int) -> int:
            result, _media = apply_watermark(
                png_bytes(220, 220, "black"),
                filename="mark.png",
                text="测",
                opacity=1,
                size=size,
                position="top-left",
                color="#FFFFFF",
            )
            with Image.open(BytesIO(result)) as image:
                bounds = ink_bounds(image)
            self.assertIsNotNone(bounds)
            assert bounds is not None
            return bounds[3] - bounds[1]

        self.assertGreater(height_for(72), height_for(16))

    def test_center_keeps_corners_dark(self) -> None:
        result, _media = apply_watermark(
            png_bytes(120, 120, "black"),
            filename="mark.png",
            text="测",
            opacity=1,
            size=28,
            position="center",
            color="#FFFFFF",
        )
        with Image.open(BytesIO(result)) as image:
            for point in ((0, 0), (image.width - 1, 0), (0, image.height - 1), (image.width - 1, image.height - 1)):
                pixel = image.getpixel(point)
                self.assertLessEqual(max(pixel[:3]), 20)
            center = image.crop((image.width // 2 - 16, image.height // 2 - 16, image.width // 2 + 16, image.height // 2 + 16))
            self.assertIsNotNone(ink_bounds(center))

    def test_top_center_sits_near_the_top_middle(self) -> None:
        result, _media = apply_watermark(
            png_bytes(160, 160, "black"),
            filename="mark.png",
            text="测",
            opacity=1,
            size=28,
            position="top-center",
            color="#FFFFFF",
        )
        with Image.open(BytesIO(result)) as image:
            bounds = ink_bounds(image)
        self.assertIsNotNone(bounds)
        assert bounds is not None
        self.assertLess(bounds[1], 40)
        self.assertLess(abs((bounds[0] + bounds[2]) / 2 - 80), 24)

    def test_bottom_center_sits_near_the_bottom_middle(self) -> None:
        result, _media = apply_watermark(
            png_bytes(160, 160, "black"),
            filename="mark.png",
            text="测",
            opacity=1,
            size=28,
            position="bottom-center",
            color="#FFFFFF",
        )
        with Image.open(BytesIO(result)) as image:
            bounds = ink_bounds(image)
        self.assertIsNotNone(bounds)
        assert bounds is not None
        self.assertGreater(bounds[3], 120)
        self.assertLess(abs((bounds[0] + bounds[2]) / 2 - 80), 24)

    def test_unknown_position_stays_at_bottom_right(self) -> None:
        result, _media = apply_watermark(
            png_bytes(160, 160, "black"),
            filename="mark.png",
            text="测",
            opacity=1,
            size=28,
            position="nope",
            color="#FFFFFF",
        )
        with Image.open(BytesIO(result)) as image:
            bounds = ink_bounds(image)
        self.assertIsNotNone(bounds)
        assert bounds is not None
        self.assertGreater(bounds[0], 80)
        self.assertGreater(bounds[1], 80)

    def test_rejects_size_outside_the_range(self) -> None:
        image = png_bytes(32, 32, "black")
        for size in (7, 201):
            with self.assertRaises(ValueError) as caught:
                apply_watermark(image, filename="mark.png", text="测", size=size)
            self.assertIn("字号", str(caught.exception))

    def test_missing_font_is_rejected(self) -> None:
        with patch("app.watermark.FONT_PATH", Path("/tmp/missing-noto.ttf")):
            with self.assertRaises(ValueError) as caught:
                apply_watermark(png_bytes(32, 32, "black"), filename="mark.png", text="测")
        self.assertIn("字体", str(caught.exception))

    def test_heic_is_written_as_jpeg(self) -> None:
        try:
            import pillow_heif
        except ImportError:
            self.skipTest("pillow-heif is not installed")
        source = Image.new("RGB", (16, 16), "blue")
        encoded = BytesIO()
        pillow_heif.from_pillow(source).save(encoded, quality=40)
        result, media = apply_watermark(encoded.getvalue(), filename="shot.heic", text="A", opacity=1)
        self.assertEqual(media, "image/jpeg")
        self.assertTrue(result.startswith(b"\xff\xd8"))


if __name__ == "__main__":
    unittest.main()
