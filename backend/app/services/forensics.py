"""Photo gate, layer 1: what the ORIGINAL file itself says (free, instant, no AI).

Blocks a photo before any report exists when its metadata proves it is
  * AI-generated  - IPTC/C2PA "digital source type" labels (trainedAlgorithmicMedia...),
                    AI tool names in the software/creator fields, Stable Diffusion
                    generation parameters in PNG text chunks
  * cropped       - the camera recorded one shape (e.g. 4:3) but the file now has another
  * too small     - a tiny image is a crop, a thumbnail or a forwarded copy, not a photo

Only the metadata sections are searched (JPEG APP/COM segments, PNG text chunks, WebP
EXIF/XMP chunks), never the compressed pixels, so random image bytes cannot match.

Layer 2 (in the same Gemini call that reads the photo) judges what metadata cannot:
photorealistic AI images, artwork, screenshots, blur, darkness and tight crops.
"""

import io
import re
import struct
import zlib
from dataclasses import dataclass

from PIL import Image

MIN_SIDE = 320
CROP_TOLERANCE = 0.03
_SOURCE_TYPES = (b"trainedAlgorithmicMedia", b"compositeWithTrainedAlgorithmicMedia",
                 b"algorithmicMedia", b"compositeSynthetic")
_AI_TOOLS = re.compile(
    rb"\b(midjourney|dall[\s\-\xc2\xb7]?e(?:\s?[23])?|stable[\s_-]?diffusion|sdxl|adobe firefly|firefly|imagen|"
    rb"leonardo\.ai|nightcafe|novelai|bing image creator|image creator from microsoft|ideogram|comfyui|"
    rb"automatic1111|dreamstudio|craiyon|ai[\s-]generated|generated (?:by|with) ai|made with (?:google )?ai|"
    rb"google ai|gemini|nano banana|chatgpt|openai|sora|grok|xai|meta ai|imagined with ai|copilot|microsoft designer|"
    rb"kling|flux\.1|recraft|playground ai|krea|seedream|kandinsky)\b", re.I)
# Apps that re-save images. A real photo edited in them normally keeps its camera make/model;
# an image with an editor's mark and NO camera data at all is an export, not a photo.
_EDITORS = re.compile(r"(picasa|photoshop|lightroom|gimp|snapseed|canva|picsart|pixelmator|affinity|facetune|remini|"
                      r"fotor|pixlr|paint\.net|krita|inshot|vsco|meitu|airbrush|lensa|polarr|befunky)", re.I)


@dataclass(frozen=True)
class CameraData:
    make: str | None = None
    model: str | None = None
    taken: str | None = None
    software: str | None = None

    @property
    def present(self) -> bool:
        """Did a camera write this file? (make/model or the moment the shutter fired)"""
        return bool(self.make or self.model or self.taken)


def camera_data(raw: bytes) -> CameraData:
    try:
        with Image.open(io.BytesIO(raw)) as img:
            exif = img.getexif()
            sub = exif.get_ifd(0x8769)
            clean = lambda v: (str(v).strip("\x00 ").strip() or None) if v else None  # noqa: E731
            return CameraData(clean(exif.get(0x010F)), clean(exif.get(0x0110)),
                              clean(sub.get(36867) or sub.get(36868)), clean(exif.get(0x0131)))
    except Exception:
        return CameraData()


@dataclass(frozen=True)
class Verdict:
    blocked: bool
    kind: str | None = None        # ai_generated | cropped | too_small
    reason: str | None = None      # shown to the citizen
    evidence: str | None = None    # recorded in the security log


OK = Verdict(False)


def _jpeg_meta(raw: bytes) -> bytes:
    out, i = [], 2
    while i + 4 <= len(raw) and raw[i] == 0xFF:
        marker = raw[i + 1]
        if marker == 0xDA:  # start of scan: pixel data follows
            break
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            i += 2
            continue
        length = struct.unpack(">H", raw[i + 2:i + 4])[0]
        if 0xE0 <= marker <= 0xEF or marker == 0xFE:
            out.append(raw[i + 4:i + 2 + length])
        i += 2 + length
    return b"\n".join(out)


def _png_meta(raw: bytes) -> bytes:
    out, i = [], 8
    while i + 8 <= len(raw):
        length = struct.unpack(">I", raw[i:i + 4])[0]
        kind = raw[i + 4:i + 8]
        data = raw[i + 8:i + 8 + length]
        if kind in (b"tEXt", b"iTXt", b"eXIf", b"caBX"):
            out.append(data)
        elif kind == b"zTXt":
            keyword, _, rest = data.partition(b"\0")
            try:
                out.append(keyword + b"\0" + zlib.decompress(rest[1:]))
            except zlib.error:
                out.append(keyword)
        elif kind == b"IDAT" or kind == b"IEND":
            break
        i += 12 + length
    return b"\n".join(out)


def _webp_meta(raw: bytes) -> bytes:
    out, i = [], 12
    while i + 8 <= len(raw):
        kind = raw[i:i + 4]
        length = struct.unpack("<I", raw[i + 4:i + 8])[0]
        if kind in (b"EXIF", b"XMP "):
            out.append(raw[i + 8:i + 8 + length])
        i += 8 + length + (length & 1)
    return b"\n".join(out)


def metadata_blob(raw: bytes) -> bytes:
    if raw.startswith(b"\xff\xd8"):
        return _jpeg_meta(raw)
    if raw.startswith(b"\x89PNG"):
        return _png_meta(raw)
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return _webp_meta(raw)
    return b""


def inspect(raw: bytes) -> Verdict:
    """Never raises: an unreadable section simply gives no evidence."""
    try:
        meta = metadata_blob(raw)
    except (struct.error, IndexError):
        meta = b""

    for label in _SOURCE_TYPES:
        if label in meta:
            return Verdict(True, "ai_generated",
                           "This image is labelled as AI-generated in its own file data. Reports need a real photo taken at the spot.",
                           f"Digital source type label: {label.decode()}")
    match = _AI_TOOLS.search(meta)
    if match:
        tool = match.group(1).decode(errors="replace")
        return Verdict(True, "ai_generated",
                       f"This image was made with an AI or image-generation tool ({tool}). Reports need a real photo taken at the spot.",
                       f"AI tool named in metadata: {tool}")
    if b"parameters" in meta and b"Steps:" in meta and b"Sampler:" in meta:
        return Verdict(True, "ai_generated",
                       "This image contains AI image-generation settings. Reports need a real photo taken at the spot.",
                       "Stable Diffusion generation parameters in PNG text")

    camera = camera_data(raw)
    if camera.software and _EDITORS.search(camera.software) and not camera.present:
        return Verdict(True, "edited",
                       "This image was exported from an editing app and has no camera data, so it isn't an original photo. "
                       "Take a live photo of the problem with 'Take photo'.",
                       f"Software tag '{camera.software}' and no camera make/model/time")

    try:
        with Image.open(io.BytesIO(raw)) as img:
            width, height = img.size
            exif = img.getexif().get_ifd(0x8769)
            shot_w, shot_h = exif.get(0xA002), exif.get(0xA003)  # size the camera recorded
    except Exception:
        return OK
    if min(width, height) < MIN_SIDE:
        return Verdict(True, "too_small",
                       "This photo is too small: it looks cropped, zoomed in or forwarded. Send the original photo from your camera.",
                       f"Image is {width}x{height}px")
    try:
        if shot_w and shot_h and int(shot_w) > 0 and int(shot_h) > 0:
            actual, original = width / height, int(shot_w) / int(shot_h)
            if abs(actual / original - 1) > CROP_TOLERANCE and abs(actual * original - 1) > CROP_TOLERANCE:
                return Verdict(True, "cropped",
                               "This photo was cropped after it was taken. Send the full, uncropped photo so officials can see the place.",
                               f"Camera recorded {shot_w}x{shot_h}, file is {width}x{height}")
    except (TypeError, ValueError, ZeroDivisionError):
        pass
    return OK


# ---- Layer 2: Gemini's visual judgement (fields added to the existing photo call) ----
IMAGE_KIND_GUIDE = """- image_kind: camera_photo (a real photo taken with a camera/phone) | ai_generated_or_artwork
  (AI-generated image, painting, drawing, cartoon, 3D render or digital art, or a photo with
  typical AI artifacts: warped text, impossible geometry, waxy or over-smooth textures,
  unnatural lighting) | screenshot_or_edited (screenshot, photo of a screen, collage, image
  with added text, stickers, frames or heavy filters) | no_photo
- image_quality: clear | blurry (the problem cannot be made out) | too_dark | cropped_or_partial
  (cropped or zoomed so tightly that the place cannot be recognised) | no_photo
Judge image_kind and image_quality strictly: officials act on these photos."""

_VISUAL_REASON = {
    "ai_generated_or_artwork": ("ai_generated", "This image looks AI-generated or like artwork, not a real photo. "
                                                "Reports need a real photo taken at the spot."),
    "screenshot_or_edited": ("edited", "This looks like a screenshot or an edited image. Take a real photo of the problem."),
    "blurry": ("blurry", "The photo is too blurry to see the problem. Hold the phone steady and take it again."),
    "too_dark": ("too_dark", "The photo is too dark to see the problem. Take it in daylight or with the flash on."),
    "cropped_or_partial": ("cropped", "The photo is cropped too tightly to recognise the place. "
                                      "Step back and include the surroundings."),
}


def visual_verdict(image_kind: str, image_quality: str) -> Verdict:
    for value in (image_kind, image_quality):
        if value in _VISUAL_REASON:
            kind, reason = _VISUAL_REASON[value]
            return Verdict(True, kind, reason, f"Gemini vision: image_kind={image_kind}, image_quality={image_quality}")
    return OK


def corner_views(jpeg: bytes, share: float = 0.3, side: int = 512) -> list[bytes]:
    """Zoomed views of the four corners (top-left, top-right, bottom-left, bottom-right), where AI
    generators stamp their marks (e.g. the Gemini sparkle sits bottom-right). Small marks become large."""
    out: list[bytes] = []
    with Image.open(io.BytesIO(jpeg)) as img:
        img = img.convert("RGB")
        w, h = img.size
        cw, ch = max(1, int(w * share)), max(1, int(h * share))
        for box in ((0, 0, cw, ch), (w - cw, 0, w, ch), (0, h - ch, cw, h), (w - cw, h - ch, w, h)):
            crop = img.crop(box)
            scale = side / max(crop.size)
            crop = crop.resize((max(1, round(crop.width * scale)), max(1, round(crop.height * scale))),
                               Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            crop.save(buf, "JPEG", quality=88)
            out.append(buf.getvalue())
    return out
