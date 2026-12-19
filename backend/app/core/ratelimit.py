"""Per-IP rate limiting for every route (default from RATE_LIMIT_DEFAULT).
Behind a proxy, run uvicorn with proxy headers so the real client IP is used."""

from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import get_settings

limiter = Limiter(key_func=get_remote_address, default_limits=[get_settings().rate_limit_default])
