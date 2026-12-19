"""Allowlist check: Olostep may only fetch official domains (gov.in, nic.in, plus any
extra ones in OLOSTEP_ALLOWED_DOMAINS). Stops the agent being steered to arbitrary sites
(SSRF / untrusted-source protection)."""

import ipaddress
from urllib.parse import urlsplit


class DisallowedUrl(ValueError):
    pass


def _is_ip_literal(host: str) -> bool:
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return False
    return True


def ensure_allowed_url(url: str, allowed_domains: list[str]) -> str:
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https"):
        raise DisallowedUrl("Only http(s) URLs can be fetched")
    host = (parts.hostname or "").lower().rstrip(".")
    if not host:
        raise DisallowedUrl("URL has no host")
    if _is_ip_literal(host):
        raise DisallowedUrl("IP-address URLs are not allowed")
    if parts.username or parts.password:
        raise DisallowedUrl("URLs with credentials are not allowed")
    if not any(host == d or host.endswith("." + d) for d in allowed_domains):
        raise DisallowedUrl(f"{host} is not an approved official domain")
    return parts.geturl()
