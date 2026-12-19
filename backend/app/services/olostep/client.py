"""Thin async client for the Olostep REST API (https://docs.olostep.com).

Endpoints we use:
  scrape  - read one official page (1 credit; +10 with Olostep's own AI extraction)
  answer  - AI answer with cited sources (20 credits)
  search  - web search limited to approved domains (15 credits)
  map     - list the pages of an official website (1 credit per 1,000 URLs)

Every successful response is cached in `olostep_cache`, so the same request
never costs credits twice within the TTL.
"""

import hashlib
import json
import logging
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Any

import httpx
from psycopg.types.json import Jsonb

from app.core.config import get_settings
from app.db.pool import DatabaseUnavailable, get_pool
from app.services.olostep.urls import ensure_allowed_url

logger = logging.getLogger(__name__)


class OlostepError(RuntimeError):
    pass


# Set to a list by a caller that wants to know how many credits its calls used.
credit_meter: ContextVar[list[int] | None] = ContextVar("olostep_credit_meter", default=None)


class OlostepClient:
    def __init__(self, *, api_key: str, base_url: str, allowed_domains: list[str], ttl_hours: int) -> None:
        self.allowed_domains = allowed_domains
        self.ttl = timedelta(hours=ttl_hours)
        self._http = httpx.AsyncClient(
            base_url=base_url,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            timeout=httpx.Timeout(150.0, connect=15.0),
        )

    async def scrape(self, url: str, *, formats: tuple[str, ...] = ("markdown",), json_schema: dict | None = None,
                     wait_ms: int = 0) -> dict:
        # country=IN: many Indian government sites refuse visitors from abroad.
        payload: dict[str, Any] = {"url_to_scrape": ensure_allowed_url(url, self.allowed_domains), "formats": list(formats),
                                   "country": "IN", "remove_images": True}
        if wait_ms:
            payload["wait_before_scraping"] = max(0, min(wait_ms, 10_000))  # let JavaScript-built pages render
        if json_schema is not None:
            payload["llm_extract"] = {"schema": json_schema}
        return await self._cached_post("/v1/scrapes", payload)

    async def answer(self, task: str, *, json_format: dict | None = None) -> dict:
        payload: dict[str, Any] = {"task": task}
        if json_format is not None:
            payload["json_format"] = json_format
        return await self._cached_post("/v1/answers", payload)

    async def search(self, query: str, *, limit: int = 5, include_domains: list[str] | None = None) -> dict:
        payload = {"query": query, "limit": max(1, min(limit, 25)), "include_domains": include_domains or self.allowed_domains}
        return await self._cached_post("/v1/searches", payload)

    async def map(self, url: str, *, search_query: str | None = None, top_n: int = 50,
                  include_urls: list[str] | None = None) -> list[str]:
        payload: dict[str, Any] = {"url": ensure_allowed_url(url, self.allowed_domains), "include_subdomain": False}
        if search_query:
            payload |= {"search_query": search_query, "top_n": max(1, min(top_n, 200))}
        if include_urls:
            payload["include_urls"] = include_urls
        data = await self._cached_post("/v1/maps", payload)
        return [u for u in data.get("urls") or [] if isinstance(u, str)]

    async def aclose(self) -> None:
        await self._http.aclose()

    async def _cached_post(self, endpoint: str, payload: dict) -> dict:
        key = hashlib.sha256((endpoint + json.dumps(payload, sort_keys=True)).encode()).hexdigest()
        cached = await self._cache_get(key)
        if cached is not None:
            return cached

        try:
            response = await self._http.post(endpoint, json=payload)
        except httpx.HTTPError as exc:
            raise OlostepError(f"Olostep request failed: {type(exc).__name__}") from exc
        if response.status_code == 429:
            raise OlostepError("Olostep rate limit reached")
        if response.status_code >= 400:
            raise OlostepError(f"Olostep returned HTTP {response.status_code}")
        data = response.json()
        credits = data.get("credits_consumed")
        if credits is None:
            credits = {"/v1/answers": 20, "/v1/searches": 15}.get(endpoint)  # documented price when not reported
        logger.info("Olostep %s used %s credits", endpoint, credits if credits is not None else "?")
        meter = credit_meter.get()
        if meter is not None and isinstance(credits, (int, float)):
            meter.append(int(credits))
        await self._cache_put(key, endpoint, payload, data)
        return data

    async def _cache_get(self, key: str) -> dict | None:
        try:
            async with get_pool().connection() as conn:
                cur = await conn.execute(
                    "select response from public.olostep_cache where cache_key = %s and expires_at > now()", (key,)
                )
                row = await cur.fetchone()
                return row["response"] if row else None
        except DatabaseUnavailable:
            return None

    async def _cache_put(self, key: str, endpoint: str, payload: dict, data: dict) -> None:
        expires = datetime.now(timezone.utc) + self.ttl
        try:
            async with get_pool().connection() as conn:
                await conn.execute(
                    """insert into public.olostep_cache (cache_key, endpoint, request, response, expires_at)
                       values (%s, %s, %s, %s, %s)
                       on conflict (cache_key) do update
                         set response = excluded.response, fetched_at = now(), expires_at = excluded.expires_at""",
                    (key, endpoint, Jsonb(payload), Jsonb(data), expires),
                )
        except Exception:
            logger.warning("Could not write Olostep cache", exc_info=True)


@lru_cache
def get_olostep() -> OlostepClient:
    settings = get_settings()
    if settings.olostep_api_key is None:
        raise OlostepError("OLOSTEP_API_KEY is not configured")
    return OlostepClient(
        api_key=settings.olostep_api_key.get_secret_value(),
        base_url=settings.olostep_base_url,
        allowed_domains=settings.olostep_domain_list,
        ttl_hours=settings.olostep_cache_ttl_hours,
    )
