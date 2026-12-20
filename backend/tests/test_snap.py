import hashlib

from app.agents.snap import SnapFacts, _short_label, _sign, verify_token


def _facts(photo: bytes) -> SnapFacts:
    return SnapFacts(hashlib.sha256(photo).hexdigest(), "2026-12-20T03:32:10+05:30", (21.1458, 79.0882), "photo")


def test_token_round_trip():
    photo = b"cleaned-jpeg-bytes"
    facts = verify_token(_sign(_facts(photo)), photo)
    assert facts is not None and facts.photo_gps == (21.1458, 79.0882) and facts.location_source == "photo"
    assert "camera data" in facts.describe()


def test_token_rejects_other_photo():
    assert verify_token(_sign(_facts(b"photo-a")), b"photo-b") is None


def test_token_rejects_tampering():
    token = _sign(_facts(b"p"))
    body, mac = token.rsplit(".", 1)
    assert verify_token(body[:-2] + "AA." + mac, b"p") is None
    assert verify_token(body + "." + "0" * 64, b"p") is None
    assert verify_token("garbage", b"p") is None


def test_short_label_drops_noise():
    label = "Ramdaspeth, Nagpur, Nagpur Urban Taluka, Nagpur, Maharashtra, 440002, India"
    assert _short_label(label) == "Ramdaspeth, Nagpur, Maharashtra"
