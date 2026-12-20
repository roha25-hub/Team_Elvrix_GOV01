"""AI Snap: the citizen sends only a photo; the agent drafts the report.

    photo -> read camera data (time, GPS) -> pick location (photo GPS, else phone GPS)
          -> place it on the map -> Gemini reads the photo -> draft for the citizen to confirm

Nothing is saved here. The citizen checks the draft and submits it through the normal
intake agent (duplicates, routing, case). The facts read from the photo are signed, so
the intake agent can trust them without the original file (which still carries the
citizen's location and is never stored).

Gemini calls: 1 (cached by photo, so re-analysing the same photo is free).
"""

import asyncio
import base64
import hashlib
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from math import asin, cos, radians, sin, sqrt

from app.agents import prompts
from app.agents.authenticity import check_photo
from app.agents.schemas import SnapDraft
from app.core.categories import CATEGORIES
from app.core.crypto import keyed_hash, safe_equals
from app.services import forensics
from app.services.geo import locate
from app.services.llm import ImageInput, LLMUnavailable, get_gateway
from app.services.media import clean_image, to_data_url

logger = logging.getLogger(__name__)
_PURPOSE = "snap-facts"
FAR_APART_M = 1000
OLD_PHOTO_DAYS = 7


class SnapRejected(Exception):
    def __init__(self, message: str, status: int = 422, evidence: str | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.evidence = evidence  # for the security log when a photo is blocked


@dataclass(frozen=True)
class SnapFacts:
    """What the server itself read from the photo (signed, so the client can't change it)."""
    sha256: str
    taken_at: str | None          # camera time, ISO
    photo_gps: tuple[float, float] | None
    location_source: str          # photo | device | none
    mode: str = "snap"            # snap | form

    def describe(self) -> str:
        parts = ["Reported with AI Snap" if self.mode == "snap" else "Photo passed the authenticity check"]
        if self.taken_at:
            parts.append("photo taken " + datetime.fromisoformat(self.taken_at).strftime("%d %b %Y, %I:%M %p") + " (camera data)")
        else:
            parts.append("no camera time in photo")
        parts.append({"photo": "location from the photo's GPS", "device": "location from the citizen's phone",
                      "none": "location typed by the citizen"}[self.location_source])
        return " · ".join(parts)


def _sign(facts: SnapFacts) -> str:
    body = base64.urlsafe_b64encode(json.dumps(facts.__dict__, separators=(",", ":")).encode()).decode()
    return body + "." + keyed_hash(_PURPOSE, body)


def verify_token(token: str, photo_bytes: bytes) -> SnapFacts | None:
    """The signed facts, if the token is genuine AND belongs to exactly this photo."""
    try:
        body, mac = token.rsplit(".", 1)
        if not safe_equals(mac, keyed_hash(_PURPOSE, body)):
            return None
        data = json.loads(base64.urlsafe_b64decode(body.encode()))
        gps = data.get("photo_gps")
        facts = SnapFacts(data["sha256"], data.get("taken_at"), tuple(gps) if gps else None, data["location_source"],
                          data.get("mode", "snap"))
    except (ValueError, KeyError, TypeError):
        return None
    return facts if safe_equals(facts.sha256, hashlib.sha256(photo_bytes).hexdigest()) else None


def _distance_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    dlat, dlon = radians(b[0] - a[0]), radians(b[1] - a[1])
    h = sin(dlat / 2) ** 2 + cos(radians(a[0])) * cos(radians(b[0])) * sin(dlon / 2) ** 2
    return 6_371_000 * 2 * asin(sqrt(h))


_NOISE = ("taluka", "tehsil", "district", "division", "india")


def _short_label(label: str) -> str:
    """'Ramdaspeth, Nagpur, Nagpur Urban Taluka, Nagpur, Maharashtra, 440002, India' -> 'Ramdaspeth, Nagpur, Maharashtra'"""
    parts: list[str] = []
    for part in (p.strip() for p in label.split(",")):
        if part and not part.isdigit() and not any(n in part.lower() for n in _NOISE) and part not in parts:
            parts.append(part)
    return ", ".join(parts[:4])[:120]


def gate(raw: bytes) -> None:
    """Photo gate, layer 1 (file metadata): runs before anything else."""
    verdict = forensics.inspect(raw)
    if verdict.blocked:
        raise SnapRejected(verdict.reason or "This photo can't be used.", 422, f"{verdict.kind}: {verdict.evidence}")


async def recognise(raw: bytes, image) -> None:
    """Photo gate, layer 2: the dedicated forensic check. Runs BEFORE any report is drafted."""
    verdict = await check_photo(image.data, forensics.camera_data(raw))
    if verdict.blocked:
        raise SnapRejected(verdict.reason or "This photo can't be used.",
                           503 if verdict.kind == "unverified" else 422, f"{verdict.kind}: {verdict.evidence}")


async def check_only(raw: bytes) -> dict:
    """For the report form: the full photo gate (file data + forensic check). Returns the cleaned
    photo and its signed facts; nothing is saved."""
    gate(raw)
    image = clean_image(raw)
    await recognise(raw, image)
    facts = SnapFacts(image.sha256, image.taken_at.isoformat() if image.taken_at else None, image.gps, "none", "form")
    return {"photo": to_data_url(image.data), "token": _sign(facts), "takenAt": facts.taken_at}


async def analyse(raw: bytes, device: tuple[float, float] | None) -> dict:
    gate(raw)                 # AI labels, cropping, tiny images: blocked before any other work
    image = clean_image(raw)  # validates, reads camera data, strips all metadata
    warnings: list[str] = []

    # Location: the photo's own GPS first (taken at the spot), else the phone's position now.
    if image.gps:
        point, source = image.gps, "photo"
        if device and _distance_m(image.gps, device) > FAR_APART_M:
            warnings.append(f"The photo was taken about {_distance_m(image.gps, device) / 1000:.1f} km from where you are now. "
                            "The report uses the photo's location.")
    elif device:
        point, source = device, "device"
    else:
        point, source = None, "none"


    taken = image.taken_at
    if taken:
        age = datetime.now(timezone.utc) - taken
        if age > timedelta(days=OLD_PHOTO_DAYS):
            warnings.append(f"This photo was taken {age.days} days ago. Make sure the problem is still there.")
        elif age < -timedelta(hours=1):
            warnings.append("The photo's date is in the future; the camera clock may be wrong.")

    async def find_place():
        return await locate(f"{point[0]}, {point[1]}") if point else None

    # 1) Recognise the photo FIRST (forensic check); the map lookup runs alongside.
    #    A fake photo stops here: no report is drafted for it.
    place_task = asyncio.create_task(find_place())
    try:
        await recognise(raw, image)
    except SnapRejected:
        place_task.cancel()
        raise
    # 2) Only a genuine photo gets a draft.
    try:
        draft = await get_gateway().generate_json(
            purpose="snap", system=prompts.SNAP,
            task="A citizen's photo is attached. Draft the grievance.",
            schema=SnapDraft, images=[ImageInput(image.data, "image/jpeg")])
        place = await place_task
    except LLMUnavailable as exc:
        place_task.cancel()
        logger.info("AI Snap unavailable: %s", exc)
        raise SnapRejected("The AI is busy right now. Try again in a minute, or use the form.", 503) from exc

    label = _short_label(place.label) if place else (f"{point[0]:.5f}, {point[1]:.5f}" if point else "")
    if point is None:
        warnings.append("We couldn't find a location. Type the address before submitting.")
    shows = draft.photo_shows.strip()[:120] or "something else"
    visual = forensics.visual_verdict(draft.image_kind, draft.image_quality)   # layer 2
    if visual.blocked:
        raise SnapRejected(visual.reason or "This photo can't be used.", 422, f"{visual.kind}: {visual.evidence} ({shows})")
    if draft.shows_civic_issue == "no":
        raise SnapRejected(f"This photo doesn't show a civic problem (it shows {shows}). "
                           "Take a photo of the problem itself, like the pothole, garbage or broken light.")
    if draft.shows_civic_issue == "unclear":
        warnings.append(f"The photo is unclear ({shows}). Check the details below, or retake it in better light.")

    facts = SnapFacts(image.sha256, taken.isoformat() if taken else None, image.gps, source)
    return {
        "category": draft.category,
        "categoryLabel": CATEGORIES[draft.category]["label"],
        "title": draft.title.strip()[:100] or "Civic issue",
        "description": draft.description.strip()[:1500] or shows,
        "photoShows": shows,
        "location": label,
        "lat": point[0] if point else None,
        "lng": point[1] if point else None,
        "locationSource": source,
        "takenAt": facts.taken_at,
        "warnings": warnings,
        "photo": to_data_url(image.data),   # cleaned copy, no metadata; sent back on submit
        "token": _sign(facts),
    }
