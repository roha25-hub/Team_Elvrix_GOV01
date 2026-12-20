"""Turns a typed address or "lat, lon" into coordinates + city, using the free
OpenStreetMap Nominatim service (max 1 request per second, India only).
Failure never blocks a report: the case is still created, just without a map pin."""

import logging
import re
from dataclasses import dataclass

import httpx

from app.core.config import get_settings
from app.services.llm.ratelimit import SlidingWindowLimiter

logger = logging.getLogger(__name__)
_COORDS = re.compile(r"^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$")
_limiter = SlidingWindowLimiter(1, 1.1)
_cache: dict[str, "Place | None"] = {}
_HEADERS = {"User-Agent": "CivicResolve/0.1 (civic grievance platform)", "Accept-Language": "en"}


@dataclass(frozen=True)
class Place:
    lat: float
    lon: float
    city: str | None
    state: str | None
    label: str


def _city(address: dict) -> str | None:
    for key in ("city", "town", "municipality", "village", "county", "state_district"):
        if address.get(key):
            return address[key]
    return None


async def locate(text: str, near: tuple[float, float] | None = None) -> Place | None:
    """`near`: the citizen's own position, if known. Place names are searched around it first
    (about 50 km), so "St Vincent Pallotti" means the one in Nagpur, not the one in Mumbai."""
    key = text.strip().lower() + (f"@{near[0]:.1f},{near[1]:.1f}" if near else "")
    if key in _cache:
        return _cache[key]
    settings = get_settings()
    if not settings.geocoder_enabled:
        return None

    coords = _COORDS.match(text)
    try:
        await _limiter.acquire()
        async with httpx.AsyncClient(base_url=settings.nominatim_url, headers=_HEADERS, timeout=8) as client:
            if coords:
                lat, lon = float(coords.group(1)), float(coords.group(2))
                if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    return None
                response = await client.get("/reverse", params={"lat": lat, "lon": lon, "format": "jsonv2", "addressdetails": 1, "zoom": 16})
                data = response.json() if response.status_code == 200 else {}
                address = data.get("address") or {}
                place = Place(lat, lon, _city(address), address.get("state"), data.get("display_name") or text)
            else:
                params = {"q": text, "format": "jsonv2", "addressdetails": 1, "limit": 1, "countrycodes": "in"}
                results = []
                if near:
                    box = f"{near[1] - 0.5},{near[0] + 0.5},{near[1] + 0.5},{near[0] - 0.5}"  # lon/lat, ~50 km
                    response = await client.get("/search", params={**params, "viewbox": box, "bounded": 1})
                    results = response.json() if response.status_code == 200 else []
                    if not results:
                        await _limiter.acquire()
                if not results:
                    response = await client.get("/search", params=params)
                    results = response.json() if response.status_code == 200 else []
                if not results:
                    _cache[key] = None
                    return None
                hit = results[0]
                address = hit.get("address") or {}
                place = Place(float(hit["lat"]), float(hit["lon"]), _city(address), address.get("state"), hit.get("display_name") or text)
    except (httpx.HTTPError, ValueError, KeyError):
        logger.info("Geocoding failed for a report location", exc_info=True)
        return None

    _cache[key] = place
    return place
