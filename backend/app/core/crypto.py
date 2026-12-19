"""Keyed hashing. One APP_SECRET is split into separate keys per purpose, so a
session key can never be used to forge an OTP hash and vice versa."""

import hashlib
import hmac

from app.core.config import get_settings


class SecretNotConfigured(RuntimeError):
    pass


def derive_key(purpose: str) -> bytes:
    secret = get_settings().app_secret
    if secret is None:
        raise SecretNotConfigured("APP_SECRET is not configured")
    return hmac.new(secret.get_secret_value().encode(), purpose.encode(), hashlib.sha256).digest()


def keyed_hash(purpose: str, value: str) -> str:
    return hmac.new(derive_key(purpose), value.encode(), hashlib.sha256).hexdigest()


def safe_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())
