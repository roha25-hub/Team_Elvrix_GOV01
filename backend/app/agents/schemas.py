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
