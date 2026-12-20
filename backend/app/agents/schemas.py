"""What Gemini must return. Kept simple (no length constraints) so Gemini's
structured-output mode accepts them; values are trimmed/validated in code after."""

from typing import Literal

from pydantic import BaseModel

from app.core.categories import Category


class Triage(BaseModel):
    category: Category
    sub_issue: str
    severity: Literal["high", "medium", "low"]
    summary: str
    work_items: list[str]
    department_code: str
    routing_confidence: float
    routing_reason: str
    photo_matches: Literal["yes", "no", "unclear", "no_photo"]
    photo_shows: str
    image_kind: Literal["camera_photo", "ai_generated_or_artwork", "screenshot_or_edited", "no_photo"]
    image_quality: Literal["clear", "blurry", "too_dark", "cropped_or_partial", "no_photo"]


class DuplicateVerdict(BaseModel):
    match_ref: str
    relation: Literal["same_issue", "new_part_of_same_incident", "different"]
    reason: str
    new_work_item: str


class EvidenceVerdict(BaseModel):
    verdict: Literal["verified", "partial", "not_verified", "insufficient"]
    same_place: Literal["yes", "no", "unclear"]
    covered_work_items: list[int]
    missing: list[str]
    observations: str
    confidence: float


class HandoverNote(BaseModel):
    summary: str
    key_facts: list[str]
    open_work: list[str]
    cautions: list[str]


class SnapDraft(BaseModel):
    image_kind: Literal["camera_photo", "ai_generated_or_artwork", "screenshot_or_edited", "no_photo"]
    image_quality: Literal["clear", "blurry", "too_dark", "cropped_or_partial", "no_photo"]
    shows_civic_issue: Literal["yes", "no", "unclear"]
    photo_shows: str
    category: Category
    title: str
    description: str
