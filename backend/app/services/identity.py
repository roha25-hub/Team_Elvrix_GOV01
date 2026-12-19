"""Indian phone numbers and Aadhaar numbers: validation and masking.

Aadhaar numbers carry a Verhoeff check digit (the last digit), so typos are caught.
We can't confirm an Aadhaar belongs to someone (that needs a UIDAI licence);
we only check it is well-formed and never store the full number."""

import re

_D = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
    [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
    [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
    [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
]
_P = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
    [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
    [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
]
_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9]


class InvalidIdentity(ValueError):
    pass


def normalize_phone(raw: str) -> str:
    """'98765 43210', '+91-9876543210', '09876543210' -> '+919876543210'."""
    digits = re.sub(r"[\s\-()]", "", raw or "")
    if digits.startswith("+91"):
        digits = digits[3:]
    elif digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        raise InvalidIdentity("Enter a valid 10-digit Indian mobile number.")
    return "+91" + digits


def mask_phone(phone: str) -> str:
    return phone[:3] + " ******" + phone[-4:]


def verhoeff_valid(number: str) -> bool:
    c = 0
    for i, ch in enumerate(reversed(number)):
        c = _D[c][_P[i % 8][int(ch)]]
    return c == 0


def verhoeff_check_digit(number: str) -> str:
    c = 0
    for i, ch in enumerate(reversed(number)):
        c = _D[c][_P[(i + 1) % 8][int(ch)]]
    return str(_INV[c])


def normalize_aadhaar(raw: str) -> str:
    digits = re.sub(r"[\s\-]", "", raw or "")
    if not re.fullmatch(r"[2-9]\d{11}", digits):
        raise InvalidIdentity("Aadhaar must be 12 digits and cannot start with 0 or 1.")
    if not verhoeff_valid(digits):
        raise InvalidIdentity("This Aadhaar number is not valid. Check for typing mistakes.")
    return digits


def mask_aadhaar(last4: str | None) -> str | None:
    return f"XXXX-XXXX-{last4}" if last4 else None


def clean_name(raw: str) -> str:
    name = re.sub(r"\s+", " ", (raw or "").strip())
    if not (2 <= len(name) <= 80) or not re.fullmatch(r"[^\W\d_][^\d<>{}]*", name):
        raise InvalidIdentity("Enter your full name (letters only, 2-80 characters).")
    return name
