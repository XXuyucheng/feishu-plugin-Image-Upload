from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

from app.plan import IMAGE_EXTENSIONS, MAX_BYTES

FONT_PATH = Path(__file__).resolve().parent / "fonts" / "NotoSansSC-Regular.ttf"
POSITIONS = {"top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right", "center"}

try:
    import pillow_heif
except ImportError:  # pragma: no cover
    pillow_heif = None
else:
    pillow_heif.register_heif_opener()


def apply_watermark(
    data: bytes,
    *,
    filename: str,
    text: str,
    position: str = "bottom-right",
    color: str = "#000000",
    opacity: float = 1,
    size: int = 100,
) -> tuple[bytes, str]:
    if size < 8 or size > 200:
        raise ValueError("字号必须在 8 到 200 之间。")
    if len(data) > MAX_BYTES:
        raise ValueError("单张图片不能超过 20MB。")
    if not _accepted_name(filename):
        raise ValueError("只接受 jpg、jpeg、png、webp、heic。")
    if not data:
        raise ValueError("图片是空的。")

    try:
        with Image.open(BytesIO(data)) as source:
            source.load()
            transposed = ImageOps.exif_transpose(source)
            image = (transposed or source).copy()
    except (OSError, ValueError) as exc:
        raise ValueError("无法读取这张图片。") from exc

    marked = _draw_text(image, text=text, position=position, color=color, opacity=opacity, size=size)
    output = BytesIO()
    if filename.lower().endswith(".png"):
        marked.save(output, format="PNG")
        return output.getvalue(), "image/png"
    rgb = marked.convert("RGB")
    rgb.save(output, format="JPEG", quality=90)
    return output.getvalue(), "image/jpeg"


def _accepted_name(filename: str) -> bool:
    return filename.lower().endswith(IMAGE_EXTENSIONS)


def _draw_text(
    image: Image.Image,
    *,
    text: str,
    position: str,
    color: str,
    opacity: float,
    size: int,
) -> Image.Image:
    base = image.convert("RGBA")
    if not text:
        return base
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    font = _font(size)
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
    width = right - left
    height = bottom - top
    x, y = _place(position, base.width, base.height, width, height)
    alpha = round(max(0.0, min(1.0, opacity)) * 255)
    draw.text((x - left, y - top), text, font=font, fill=(*_parse_color(color), alpha))
    return Image.alpha_composite(base, overlay)


def _place(position: str, image_width: int, image_height: int, text_width: int, text_height: int) -> tuple[int, int]:
    if position not in POSITIONS:
        position = "bottom-right"
    margin = 4
    if position == "top-left":
        return margin, margin
    if position == "top-center":
        return max(0, (image_width - text_width) // 2), margin
    if position == "top-right":
        return max(0, image_width - text_width - margin), margin
    if position == "bottom-left":
        return margin, max(0, image_height - text_height - margin)
    if position == "bottom-center":
        return max(0, (image_width - text_width) // 2), max(0, image_height - text_height - margin)
    if position == "center":
        return max(0, (image_width - text_width) // 2), max(0, (image_height - text_height) // 2)
    return max(0, image_width - text_width - margin), max(0, image_height - text_height - margin)


def _font(size: int) -> ImageFont.FreeTypeFont:
    if not FONT_PATH.is_file():
        raise ValueError("缺少中文字体，无法绘制水印。")
    return ImageFont.truetype(FONT_PATH, size)


def _parse_color(color: str) -> tuple[int, int, int]:
    value = color.removeprefix("#")
    if len(value) == 3:
        value = "".join(channel * 2 for channel in value)
    if len(value) != 6:
        return (255, 255, 255)
    return tuple(int(value[index:index + 2], 16) for index in (0, 2, 4))  # type: ignore[return-value]
