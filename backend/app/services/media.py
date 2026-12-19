"""Photo uploads (OWASP file-upload rules).

* Accept only JPEG / PNG / WebP, checked by the file's magic bytes - not its name.
* Max 5 MB, max 40 megapixels (blocks "decompression bomb" images).
* Re-encoded to a clean JPEG (<= 1200 px): strips hidden payloads and metadata.
* A 64-bit difference hash ("dHash") lets the agent spot the same photo being reused.
* Before metadata is stripped, the camera's GPS position and capture time (if present) are
  read so the evidence agent can check WHERE and WHEN a repair photo was taken.
"""

import base64
import binascii
import hashlib
import io
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import UUID

from PIL import Image, ImageOps, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 40_000_000
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_SIDE = 1200
_DATA_URL = re.compile(r"^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$")


class InvalidImage(ValueError):
    pass


@dataclass(frozen=True)
class CleanImage:
    data: bytes
    sha256: str
    phash: str
    width: int
    height: int
    gps: tuple[float, float] | None = None
    taken_at: datetime | None = None


_IST = timezone(timedelta(hours=5, minutes=30))


def _exif_facts(img: Image.Image) -> tuple[tuple[float, float] | None, datetime | None]:
    """Camera GPS (decimal degrees) and capture time, or None. Never raises."""
    gps = taken = None
    try:
        exif = img.getexif()
        info = exif.get_ifd(0x8825)  # GPS IFD

        def degrees(values, ref) -> float:
            d, m, sec = (float(v) for v in values)
            value = d + m / 60 + sec / 3600
            return -value if ref in ("S", "W") else value

        if info.get(2) and info.get(4):
            lat, lon = degrees(info[2], info.get(1)), degrees(info[4], info.get(3))
            if -90 <= lat <= 90 and -180 <= lon <= 180 and (lat, lon) != (0.0, 0.0):
                gps = (round(lat, 6), round(lon, 6))
        stamp = exif.get_ifd(0x8769).get(36867) or exif.get(306)  # DateTimeOriginal, else DateTime
        if stamp:
            taken = datetime.strptime(str(stamp).strip()[:19], "%Y:%m:%d %H:%M:%S").replace(tzinfo=_IST)
    except Exception:  # metadata is optional and often malformed
        pass
    return gps, taken


def _sniff(raw: bytes) -> str | None:
    if raw.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "webp"
    return None


def decode_data_url(value: str) -> bytes:
    match = _DATA_URL.match(value or "")
    if not match:
        raise InvalidImage("Photo must be a JPEG, PNG or WebP image.")
    try:
        raw = base64.b64decode(match.group(2), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise InvalidImage("Photo data is corrupted.") from exc
    if len(raw) > MAX_UPLOAD_BYTES:
        raise InvalidImage("Photo is larger than 5 MB.")
    if _sniff(raw) is None:
        raise InvalidImage("Photo content is not a JPEG, PNG or WebP image.")
    return raw


def dhash(image: Image.Image) -> str:
    small = image.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    pixels = small.tobytes()  # one byte per pixel in "L" mode
    bits = 0
    for row in range(8):
        for col in range(8):
            bits = (bits << 1) | (pixels[row * 9 + col] > pixels[row * 9 + col + 1])
    return f"{bits:016x}"


def hamming(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def clean_image(raw: bytes) -> CleanImage:
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(raw)) as img:
            gps, taken_at = _exif_facts(img)
            img = ImageOps.exif_transpose(img).convert("RGB")
            img.thumbnail((MAX_SIDE, MAX_SIDE))
            out = io.BytesIO()
            img.save(out, format="JPEG", quality=82, optimize=True)  # no EXIF written
            data = out.getvalue()
            return CleanImage(data, hashlib.sha256(data).hexdigest(), dhash(img), img.width, img.height, gps, taken_at)
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as exc:
        raise InvalidImage("This image could not be read. Try another photo.") from exc


def to_data_url(data: bytes) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(data).decode()


async def store_photo(conn, data_url: str, uploaded_by: UUID | None) -> tuple[UUID, CleanImage]:
    image = clean_image(decode_data_url(data_url))
    return await store_clean(conn, image, uploaded_by), image


async def store_clean(conn, image: CleanImage, uploaded_by: UUID | None) -> UUID:
    """Saves an already-cleaned image (used when the agent checked it before saving anything)."""
    cur = await conn.execute(
        """insert into public.media (sha256, phash, mime, width, height, bytes, uploaded_by)
           values (%s, %s, 'image/jpeg', %s, %s, %s, %s) returning id""",
        (image.sha256, image.phash, image.width, image.height, image.data, uploaded_by),
    )
    return (await cur.fetchone())["id"]


async def load_photos(conn, ids: set[UUID]) -> dict[UUID, str]:
    if not ids:
        return {}
    cur = await conn.execute("select id, bytes from public.media where id = any(%s)", (list(ids),))
    return {row["id"]: to_data_url(bytes(row["bytes"])) for row in await cur.fetchall()}


async def load_bytes(conn, media_id: UUID | None) -> bytes | None:
    if media_id is None:
        return None
    cur = await conn.execute("select bytes from public.media where id = %s", (media_id,))
    row = await cur.fetchone()
    return bytes(row["bytes"]) if row else None
