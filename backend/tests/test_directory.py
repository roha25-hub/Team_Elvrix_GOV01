"""Department directory import: the plain-code parts (no network, no AI)."""

from app.core.categories import CATEGORIES
from app.services.directory import compact_page, department_code, fill_category_gaps, pick_email, pick_phone

SITEMAP = """
Site Map
========
Departments
*   [Public Health Engineering Department](/public-health-engineering-department)
*   [Electrical Department](/electrical-department)
*   [Health Department](/health-department)
*   [Garden Department](/garden-department)
*   [Electrical Department](/electrical-department)
*   [Hospital Registration](https://nmchospitalregistration.com/)
*   [Birth and Death](http://117.197.126.243:8780/egbnd/SearchReports.do)
*   [Contact](mailto:someone@example.com)
"""


def test_compact_page_numbers_official_links_only():
    links, lines = compact_page(SITEMAP, "https://www.nmcnagpur.gov.in/site-map")
    urls = [u for _, u in links]
    assert urls[0] == "https://www.nmcnagpur.gov.in/public-health-engineering-department"
    assert len(urls) == 4                                   # duplicate removed
    assert not any("nmchospitalregistration" in u or "117.197" in u for u in urls)  # non-government / IP links dropped
    assert "[1] Public Health Engineering Department" in lines
    assert "## Departments" in lines


def test_contacts_are_picked_from_page_text():
    text = "Office: 0712-2567401, Toll free 1800 233 3764. Email: ee-elect[at]nmcnagpur[dot]gov[dot]in or x@gmail.com"
    assert pick_phone(text) == "1800 233 3764"
    assert pick_phone("Call 0712-2567401 today") == "0712-2567401"
    assert pick_phone("Ref no 028001441") is None          # too short to be a phone number
    assert pick_email(text) == "ee-elect@nmcnagpur.gov.in"  # official address preferred


def test_department_codes_are_stable():
    assert department_code("Public Health Engineering Department") == "PUBLIC-HEALTH-ENGINEERING"
    assert department_code("Sky Sign & Advertisement Department") == "SKY-SIGN-ADVERTISEMENT"


def test_every_category_finds_a_home_when_possible():
    depts = [
        {"name": "Public Health Engineering Department", "categories": ["water", "drainage"]},
        {"name": "Health Department", "categories": ["sanitation"]},
        {"name": "General Administration Department", "categories": []},
    ]
    fill_category_gaps(depts)
    by_name = {d["name"]: d["categories"] for d in depts}
    assert "animals" in by_name["Health Department"]                    # not the engineering department
    assert "animals" not in by_name["Public Health Engineering Department"]
    assert "other" in by_name["General Administration Department"]
    assert set(CATEGORIES) >= {c for d in depts for c in d["categories"]}
