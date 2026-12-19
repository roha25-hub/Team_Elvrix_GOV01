import pytest

from app.services.identity import (
    InvalidIdentity,
    clean_name,
    mask_aadhaar,
    mask_phone,
    normalize_aadhaar,
    normalize_phone,
    verhoeff_check_digit,
    verhoeff_valid,
)


@pytest.mark.parametrize("raw", ["9876543210", "+91 98765 43210", "+91-9876543210", "09876543210", "919876543210"])
def test_phone_formats_normalise(raw):
    assert normalize_phone(raw) == "+919876543210"


@pytest.mark.parametrize("raw", ["12345", "5876543210", "98765432101", "abcdefghij", ""])
def test_bad_phones_rejected(raw):
    with pytest.raises(InvalidIdentity):
        normalize_phone(raw)


def test_verhoeff_round_trip():
    base = "23456789012"
    number = base + verhoeff_check_digit(base)
    assert verhoeff_valid(number)
    assert normalize_aadhaar(number[:4] + " " + number[4:8] + " " + number[8:]) == number


def test_aadhaar_typo_is_caught():
    base = "23456789012"
    good = base + verhoeff_check_digit(base)
    typo = good[:5] + str((int(good[5]) + 1) % 10) + good[6:]
    with pytest.raises(InvalidIdentity):
        normalize_aadhaar(typo)


@pytest.mark.parametrize("raw", ["012345678901", "1234 5678 9012", "2345678", "abcd efgh ijkl"])
def test_malformed_aadhaar_rejected(raw):
    with pytest.raises(InvalidIdentity):
        normalize_aadhaar(raw)


def test_masks_never_show_full_numbers():
    assert mask_phone("+919876543210") == "+91 ******3210"
    assert mask_aadhaar("1234") == "XXXX-XXXX-1234"


def test_names():
    assert clean_name("  Asha   Patil ") == "Asha Patil"
    assert clean_name("राजेश कुमार") == "राजेश कुमार"
    for bad in ("A", "1234", "<script>", "x" * 81):
        with pytest.raises(InvalidIdentity):
            clean_name(bad)
