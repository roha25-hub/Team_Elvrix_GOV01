import pytest

from app.services.olostep.urls import DisallowedUrl, ensure_allowed_url

ALLOWED = ["gov.in", "nic.in"]


@pytest.mark.parametrize("url", [
    "https://nmcnagpur.gov.in/departments",
    "https://www.india.gov.in/",
    "http://pgportal.gov.in/",
    "https://gov.in/",
])
def test_official_domains_allowed(url):
    assert ensure_allowed_url(url, ALLOWED)


@pytest.mark.parametrize("url", [
    "https://evil.com/",
    "https://gov.in.evil.com/",
    "https://fakegov.in/",
    "https://127.0.0.1/",
    "http://[::1]/",
    "file:///etc/passwd",
    "https://user:pass@nmcnagpur.gov.in/",
    "ftp://nic.in/",
])
def test_everything_else_blocked(url):
    with pytest.raises(DisallowedUrl):
        ensure_allowed_url(url, ALLOWED)
