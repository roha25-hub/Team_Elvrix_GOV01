"""Shared types for LLM providers."""

from dataclasses import dataclass
from typing import Protocol, Sequence

from pydantic import BaseModel


@dataclass(frozen=True)
class ImageInput:
    data: bytes
    mime_type: str  # image/jpeg, image/png or image/webp


@dataclass(frozen=True)
class LLMResult:
    text: str
    input_tokens: int | None
    output_tokens: int | None


class LLMError(Exception):
    """The provider failed for this request (bad output, client error)."""


class RateLimited(LLMError):
    """Free-tier limit reached (HTTP 429). The gateway moves on to the next provider."""


class ProviderUnavailable(LLMError):
    """Provider is down, timing out or returning 5xx."""


class LLMUnavailable(Exception):
    """Every provider failed or the daily budget is used up. Callers must mark the
    agent step as Failed/Uncertain - never guess an answer."""


class Provider(Protocol):
    name: str
    model: str
    supports_images: bool

    async def generate_json(
        self,
        *,
        system: str,
        user: str,
        schema: type[BaseModel],
        images: Sequence[ImageInput],
    ) -> LLMResult: ...
