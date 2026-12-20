"""Photo gate, layer 2: a dedicated forensic look at the picture, BEFORE any report is drafted.

Gemini receives the photo plus zoomed views of its four corners (AI generators stamp their
marks there: the Gemini sparkle is a small four-pointed star at the bottom-right) and is asked
one thing only: is this a real photo taken at the spot?

Blocked when:
  * any AI generator watermark or label is visible                    (always)
  * it looks AI-generated: "high"                                     (always)
  * it looks AI-generated: "medium" and the file has NO camera data   (stricter for anonymous files)
  * it is a screenshot / edited image, or blurry, too dark, cropped
If the check cannot run (AI busy), a photo WITHOUT camera data is refused ("try again"),
because nothing else vouches for it. One call, cached per photo.
"""

import logging
from typing import Literal

from pydantic import BaseModel

from app.services import forensics
from app.services.forensics import CameraData, Verdict
from app.services.llm import ImageInput, LLMUnavailable, get_gateway

logger = logging.getLogger(__name__)


class AuthenticityCheck(BaseModel):
    ai_watermark: Literal["none", "gemini_sparkle", "other_ai_logo_or_text"]
    watermark_where: str
    looks_ai_generated: Literal["low", "medium", "high"]
    is_screenshot_or_edited: bool
    image_quality: Literal["clear", "blurry", "too_dark", "cropped_or_partial"]
    reasons: str


PROMPT = """You are the photo-forensics checker of an Indian government complaint system.
Citizens must upload REAL photos taken at the spot; AI-generated or edited images must be refused.
Image 1 is the full photo. Images 2-5 are zoomed views of its corners: top-left, top-right,
bottom-left, bottom-right. AI image generators stamp their marks in corners.
Answer:
- ai_watermark: inspect every corner view closely. gemini_sparkle = the Google Gemini mark, a
  small four-pointed star/sparkle (often white or translucent, usually bottom-right corner), even
  if faint. other_ai_logo_or_text = any other AI generator mark: DALL-E coloured squares,
  "Imagined with AI", "AI generated", "Made with AI", Meta AI, Grok, Microsoft Copilot/Designer,
  Midjourney, Adobe Content Credentials "cr" icon. none = no such mark. Shop signs, street text,
  number plates and graffiti are NOT watermarks.
- watermark_where: which corner, or "" when none
- looks_ai_generated: low | medium | high. AI signs: painterly or too-perfect lighting, warped or
  nonsense lettering on signs, melted or duplicated objects, deformed vehicles or people,
  inconsistent shadows or perspective, plastic-smooth textures, "too picturesque" composition.
- is_screenshot_or_edited: screenshot, photo of a screen, collage, added text/stickers/frames,
  heavy filters
- image_quality: clear | blurry | too_dark | cropped_or_partial (place cannot be recognised)
- reasons: one short factual sentence
Be strict: a fake image marked real sends officials to a problem that does not exist."""


async def check_photo(jpeg: bytes, camera: CameraData) -> Verdict:
    images = [ImageInput(jpeg, "image/jpeg")] + [ImageInput(c, "image/jpeg") for c in forensics.corner_views(jpeg)]
    camera_note = ("The file has camera data (make/model or capture time)." if camera.present
                   else "The file has NO camera data at all.")
    try:
        result = await get_gateway().generate_json(
            purpose="photo-forensics", system=PROMPT, task=f"Check this photo. {camera_note}",
            schema=AuthenticityCheck, images=images)
    except LLMUnavailable as exc:
        logger.info("Photo forensics unavailable: %s", exc)
        if camera.present:
            return forensics.OK   # the camera data vouches for it; the intake agent checks again
        return Verdict(True, "unverified", "We couldn't verify this photo right now. Try again in a minute, "
                                           "or take a live photo with 'Take photo'.", "AI check unavailable, no camera data")

    why = result.reasons.strip()[:200]
    if result.ai_watermark != "none":
        mark = "Gemini sparkle" if result.ai_watermark == "gemini_sparkle" else "AI generator mark"
        where = f" ({result.watermark_where.strip()[:40]})" if result.watermark_where.strip() else ""
        return Verdict(True, "ai_generated",
                       f"This image carries an AI generator's watermark ({mark}{where}). "
                       "Reports need a real photo taken at the spot.",
                       f"Visible AI watermark: {result.ai_watermark}{where}. {why}")
    if result.looks_ai_generated == "high" or (result.looks_ai_generated == "medium" and not camera.present):
        return Verdict(True, "ai_generated",
                       "This image looks AI-generated, not like a real photo. Take a live photo of the problem "
                       "with 'Take photo'.",
                       f"looks_ai_generated={result.looks_ai_generated}, camera data: {camera.present}. {why}")
    if result.is_screenshot_or_edited:
        return Verdict(True, "edited", "This looks like a screenshot or an edited image. Take a real photo of the problem.",
                       f"Screenshot or edited. {why}")
    visual = forensics.visual_verdict("camera_photo", result.image_quality)
    if visual.blocked:
        return Verdict(True, visual.kind, visual.reason, f"image_quality={result.image_quality}. {why}")
    return forensics.OK
