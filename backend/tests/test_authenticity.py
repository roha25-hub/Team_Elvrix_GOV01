import asyncio

import pytest

from app.agents import authenticity
from app.agents.authenticity import AuthenticityCheck, check_photo
from app.services.forensics import CameraData
from app.services.llm import LLMUnavailable
from tests.test_forensics import jpeg

CAMERA = CameraData(make="Samsung", model="SM-A546E", taken="2026:12:20 09:00:00")
NO_CAMERA = CameraData()


class FakeGateway:
    def __init__(self, result=None, fail=False):
        self.result, self.fail, self.images = result, fail, 0

    async def generate_json(self, *, images, **kwargs):
        self.images = len(images)
        if self.fail:
            raise LLMUnavailable("busy")
        return self.result


def run(monkeypatch, camera, fail=False, **fields):
    base = {"ai_watermark": "none", "watermark_where": "", "looks_ai_generated": "low",
            "is_screenshot_or_edited": False, "image_quality": "clear", "reasons": "ok"}
    gateway = FakeGateway(AuthenticityCheck(**{**base, **fields}), fail)
    monkeypatch.setattr(authenticity, "get_gateway", lambda: gateway)
    verdict = asyncio.run(check_photo(jpeg(), camera))
    return verdict, gateway


def test_real_photo_passes_and_corners_are_sent(monkeypatch):
    verdict, gateway = run(monkeypatch, CAMERA)
    assert not verdict.blocked and gateway.images == 5   # full photo + 4 corner zooms


@pytest.mark.parametrize("camera", [CAMERA, NO_CAMERA])
def test_watermark_always_blocks(monkeypatch, camera):
    verdict, _ = run(monkeypatch, camera, ai_watermark="gemini_sparkle", watermark_where="bottom-right")
    assert verdict.blocked and "Gemini sparkle" in verdict.reason


def test_medium_ai_likeness_blocks_only_without_camera_data(monkeypatch):
    assert run(monkeypatch, NO_CAMERA, looks_ai_generated="medium")[0].blocked
    assert not run(monkeypatch, CAMERA, looks_ai_generated="medium")[0].blocked
    assert run(monkeypatch, CAMERA, looks_ai_generated="high")[0].blocked


def test_edited_blurry_and_dark_are_blocked(monkeypatch):
    assert run(monkeypatch, CAMERA, is_screenshot_or_edited=True)[0].kind == "edited"
    assert run(monkeypatch, CAMERA, image_quality="blurry")[0].kind == "blurry"
    assert run(monkeypatch, CAMERA, image_quality="too_dark")[0].kind == "too_dark"


def test_when_ai_is_busy_only_camera_photos_pass(monkeypatch):
    assert not run(monkeypatch, CAMERA, fail=True)[0].blocked
    verdict = run(monkeypatch, NO_CAMERA, fail=True)[0]
    assert verdict.blocked and verdict.kind == "unverified"
