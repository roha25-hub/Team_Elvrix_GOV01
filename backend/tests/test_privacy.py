from app.services.privacy import redact


def test_removes_indian_phone_numbers():
    for raw in ("call 9876543210", "call +91 98765 43210", "call 098765-43210", "call +91-9876543210"):
        assert "[phone removed]" in redact(raw), raw
        assert "98765" not in redact(raw)


def test_removes_email_aadhaar_and_pan():
    text = "mail ravi.k@example.com, aadhaar 2345 6789 0123, pan ABCDE1234F"
    out = redact(text)
    assert "example.com" not in out
    assert "6789" not in out
    assert "ABCDE1234F" not in out


def test_keeps_ordinary_text_and_short_numbers():
    text = "Water logging near gate 2 of school, 3 days, ward 14"
    assert redact(text) == text
