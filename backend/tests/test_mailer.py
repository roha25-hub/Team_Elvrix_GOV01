import pytest

from app.core.categories import guess_categories
from app.services.mailer import mask_email, normalize_email


def test_email_is_normalised_and_validated():
    assert normalize_email("  Asha.Patil@Example.COM ") == "asha.patil@example.com"
    for bad in ("", "asha", "asha@", "@example.com", "a b@example.com", "x" * 130 + "@example.com"):
        with pytest.raises(ValueError):
            normalize_email(bad)


def test_email_is_masked_for_display():
    assert mask_email("asha.patil@example.com") == "as••••••@example.com"
    assert mask_email("ab@example.com").endswith("@example.com") and "ab" not in mask_email("ab@example.com")[2:]


def test_new_department_types_are_recognised():
    assert "highway" in guess_categories("Highways Division (NHAI / State PWD)")
    assert guess_categories("Power Supply (MSEDCL)") == ["electricity"]
    assert guess_categories("Traffic Police & Signals") == ["traffic"]
    assert "health" in guess_categories("Health Department")
    assert "health" not in guess_categories("Public Health Engineering Department")
