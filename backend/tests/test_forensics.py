import io
import os
import struct
import zlib

from PIL import Image

from app.services.forensics import inspect, visual_verdict


def jpeg(size=(1000, 750), exif: dict | None = None, exif_ifd: dict | None = None, noise=False) -> bytes:
    img = Image.frombytes("RGB", size, os.urandom(size[0] * size[1] * 3)) if noise else Image.new("RGB", size, (90, 90, 90))
    e = Image.Exif()
    for k, v in (exif or {}).items():
        e[k] = v
    if exif_ifd:
        ifd = e.get_ifd(0x8769)
        ifd.update(exif_ifd)
    out = io.BytesIO()
    img.save(out, "JPEG", exif=e)
    return out.getvalue()


def with_segment(raw: bytes, marker: int, payload: bytes) -> bytes:
    """Insert an APPn segment right after the JPEG start marker."""
    return raw[:2] + bytes([0xFF, marker]) + struct.pack(">H", len(payload) + 2) + payload + raw[2:]


def png_with_text(keyword: bytes, text: bytes, size=(800, 600)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, (50, 50, 50)).save(out, "PNG")
    raw = out.getvalue()
    data = keyword + b"\0" + text
    chunk = struct.pack(">I", len(data)) + b"tEXt" + data + struct.pack(">I", zlib.crc32(b"tEXt" + data))
    return raw[:33] + chunk + raw[33:]  # after the IHDR chunk


def test_real_looking_photo_passes():
    assert not inspect(jpeg(exif={0x010F: "Samsung", 0x0110: "SM-A546E"},
                            exif_ifd={0xA002: 4000, 0xA003: 3000})).blocked


def test_noise_photo_without_metadata_passes():
    assert not inspect(jpeg(size=(1200, 900), noise=True)).blocked   # pixels are never searched


def test_ai_tool_in_software_tag_is_blocked():
    v = inspect(jpeg(exif={0x0131: "Midjourney v6"}))
    assert v.blocked and v.kind == "ai_generated" and "midjourney" in v.evidence.lower()


def test_iptc_ai_source_type_in_xmp_is_blocked():
    xmp = b"http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><Iptc4xmpExt:DigitalSourceType>" \
          b"http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType></x:xmpmeta>"
    v = inspect(with_segment(jpeg(), 0xE1, xmp))
    assert v.blocked and v.kind == "ai_generated"


def test_c2pa_from_a_real_camera_is_not_blocked():
    # Content Credentials on a genuine capture say "digitalCapture", which is fine.
    manifest = b"JP\0\0jumbc2pa ... digitalsourcetype/digitalCapture ... Google Pixel"
    assert not inspect(with_segment(jpeg(), 0xEB, manifest)).blocked


def test_stable_diffusion_png_parameters_are_blocked():
    v = inspect(png_with_text(b"parameters", b"a pothole, Steps: 20, Sampler: Euler a, CFG scale: 7"))
    assert v.blocked and v.kind == "ai_generated"


def test_cropped_photo_is_blocked_but_resized_photo_is_not():
    camera = {0xA002: 4000, 0xA003: 3000}
    assert inspect(jpeg(size=(800, 800), exif_ifd=camera)).kind == "cropped"
    assert not inspect(jpeg(size=(1000, 750), exif_ifd=camera)).blocked     # same 4:3 shape, just smaller
    assert not inspect(jpeg(size=(750, 1000), exif_ifd=camera)).blocked     # rotated


def test_tiny_image_is_blocked():
    assert inspect(jpeg(size=(200, 150))).kind == "too_small"


def test_visual_verdicts():
    assert visual_verdict("ai_generated_or_artwork", "clear").kind == "ai_generated"
    assert visual_verdict("screenshot_or_edited", "clear").kind == "edited"
    assert visual_verdict("camera_photo", "blurry").kind == "blurry"
    assert visual_verdict("camera_photo", "too_dark").kind == "too_dark"
    assert visual_verdict("camera_photo", "cropped_or_partial").kind == "cropped"
    assert not visual_verdict("camera_photo", "clear").blocked
    assert not visual_verdict("no_photo", "no_photo").blocked


# ---- editor exports, camera data, corner zooms -------------------------------------------
from app.services.forensics import camera_data, corner_views  # noqa: E402


def test_editor_export_without_camera_data_is_blocked():
    v = inspect(jpeg(exif={0x0131: "Picasa"}))
    assert v.blocked and v.kind == "edited"


def test_edited_real_photo_with_camera_data_passes():
    raw = jpeg(exif={0x0131: "Snapseed 2.0", 0x010F: "Xiaomi", 0x0110: "Redmi Note 12"},
               exif_ifd={36867: "2026:12:20 09:15:00", 0xA002: 4000, 0xA003: 3000})
    assert camera_data(raw).present and not inspect(raw).blocked


def test_gemini_and_other_ai_names_are_recognised():
    for name in ("Made with Google AI", "Gemini", "ChatGPT", "Grok", "Meta AI"):
        assert inspect(jpeg(exif={0x0131: name})).kind == "ai_generated", name


def test_corner_views_zoom_all_four_corners():
    views = corner_views(jpeg(size=(900, 1200)))
    assert len(views) == 4
    assert all(max(Image.open(io.BytesIO(v)).size) == 512 for v in views)
