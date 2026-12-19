"""LLM layer. Agent code only ever calls `get_gateway().generate_json(...)`;
it never talks to Gemini directly."""

from app.services.llm.base import ImageInput, LLMUnavailable
from app.services.llm.gateway import LLMGateway, get_gateway

__all__ = ["ImageInput", "LLMGateway", "LLMUnavailable", "get_gateway"]
