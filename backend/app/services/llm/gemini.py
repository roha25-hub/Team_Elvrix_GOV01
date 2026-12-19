"""Gemini (Google AI Studio free tier). Primary provider; the only one that can read photos."""

from typing import Sequence

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel

from app.services.llm.base import ImageInput, LLMError, LLMResult, ProviderUnavailable, RateLimited


class GeminiProvider:
    name = "gemini"
    supports_images = True

    def __init__(self, *, api_key: str, model: str, timeout_s: float) -> None:
        self.model = model
        self._client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(
                timeout=int(timeout_s * 1000),                  # milliseconds
                retry_options=types.HttpRetryOptions(attempts=1),  # the gateway's model chain is our retry
            ),
        )

    async def generate_json(
        self,
        *,
        system: str,
        user: str,
        schema: type[BaseModel],
        images: Sequence[ImageInput],
    ) -> LLMResult:
        parts = [types.Part.from_bytes(data=img.data, mime_type=img.mime_type) for img in images]
        parts.append(types.Part.from_text(text=user))
        config = types.GenerateContentConfig(
            system_instruction=system,
            response_mime_type="application/json",
            response_schema=schema,
            temperature=0.2,
            max_output_tokens=4096,
        )
        try:
            response = await self._client.aio.models.generate_content(
                model=self.model,
                contents=[types.Content(role="user", parts=parts)],
                config=config,
            )
        except genai_errors.APIError as exc:
            if exc.code == 429:
                raise RateLimited("Gemini free-tier limit reached") from exc
            if exc.code is not None and exc.code >= 500:
                raise ProviderUnavailable(f"Gemini server error {exc.code}") from exc
            raise LLMError(f"Gemini request rejected ({exc.code})") from exc
        except Exception as exc:  # timeouts, dropped connections, DNS... -> try the next model
            raise ProviderUnavailable(f"Gemini unreachable ({type(exc).__name__})") from exc

        text = response.text
        if not text:
            raise LLMError("Gemini returned no text (blocked or empty)")
        usage = response.usage_metadata
        return LLMResult(
            text=text,
            input_tokens=getattr(usage, "prompt_token_count", None),
            output_tokens=getattr(usage, "candidates_token_count", None),
        )
