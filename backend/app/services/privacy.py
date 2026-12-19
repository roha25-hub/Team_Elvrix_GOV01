"""Removes personal details before text is shown publicly or sent to a free LLM
(free tiers may use inputs for training). Covers Indian formats."""

import re

_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# +91 98765 43210 / 098765-43210 / 9876543210
_PHONE = re.compile(r"(?<![\d+])(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)")
# Aadhaar: 12 digits, often grouped 4-4-4
_AADHAAR = re.compile(r"(?<!\d)[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?!\d)")
# PAN: ABCDE1234F
_PAN = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")


def redact(text: str) -> str:
    text = _EMAIL.sub("[email removed]", text)
    text = _PHONE.sub("[phone removed]", text)
    text = _AADHAAR.sub("[id removed]", text)
    text = _PAN.sub("[id removed]", text)
    return text
