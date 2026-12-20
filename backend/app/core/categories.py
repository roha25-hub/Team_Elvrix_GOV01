"""Complaint categories - one list used by the API, the AI prompts and the directory importer.
Must match the database enum `issue_category` and the frontend's utils/categories.ts."""

from typing import Literal

Category = Literal["road", "highway", "water", "drainage", "light", "electricity", "traffic", "waste", "park", "sanitation",
                   "health", "encroachment", "animals", "other"]

CATEGORIES: dict[str, dict] = {
    "road": {"label": "Roads & footpaths", "meaning": "potholes, damaged city roads or footpaths, broken speed breakers, road cave-ins",
             "keywords": ("public work", "pwd", "road", "hot mix", "engineering")},
    "highway": {"label": "Highways", "meaning": "potholes or damage on a national or state highway, expressway or highway flyover, "
                                                "missing highway signs or crash barriers",
                "keywords": ("highway", "nhai", "msrdc", "expressway")},
    "water": {"label": "Water supply", "meaning": "no water, low pressure, pipeline leaks, contaminated or dirty tap water",
              "keywords": ("water", "jal", "public health engineering", "phe")},
    "drainage": {"label": "Drainage & sewage", "meaning": "blocked drains, sewage overflow, open manholes, waterlogging after rain",
                 "keywords": ("drain", "sewer", "sewage", "public health engineering", "phe", "public work")},
    "light": {"label": "Street lights", "meaning": "street lights not working, damaged street-light poles",
              "keywords": ("electrical", "street light", "lighting")},
    "electricity": {"label": "Power supply", "meaning": "power cuts, low voltage, sparking transformers, fallen or hanging "
                                                        "power lines, electric shock risk (not street lights)",
                    "keywords": ("msedcl", "mahavitaran", "power supply", "discom", "electricity board")},
    "traffic": {"label": "Traffic & signals", "meaning": "broken traffic signals, missing road signs or markings, "
                                                         "dangerous junctions, illegal parking blocking traffic",
                "keywords": ("traffic", "signal")},
    "waste": {"label": "Garbage & waste", "meaning": "garbage not collected, overflowing bins, illegal dumping, burning garbage",
              "keywords": ("solid waste", "swm", "sanitation", "conservancy", "cleaning")},
    "park": {"label": "Parks & trees", "meaning": "parks, gardens, fallen or dangerous trees, tree trimming",
             "keywords": ("garden", "park", "tree", "horticulture", "environment")},
    "sanitation": {"label": "Sanitation & toilets", "meaning": "dirty or broken public toilets, open defecation, unclean public places",
                   "keywords": ("sanitation", "toilet", "conservancy")},
    "health": {"label": "Public health", "meaning": "mosquito breeding, disease outbreaks (dengue, malaria, cholera), dead animals, "
                                                    "unhygienic food stalls, contaminated food",
               "keywords": ("health", "malaria", "epidemic", "medical")},
    "encroachment": {"label": "Encroachment", "meaning": "footpath or road encroachment, illegal hoardings, unauthorised construction",
                     "keywords": ("encroachment", "enforcement", "anti-encroachment", "town planning", "estate")},
    "animals": {"label": "Stray animals", "meaning": "stray dogs, stray cattle on roads, animal bites",
                "keywords": ("veterinary", "animal", "health", "cattle")},
    "other": {"label": "Other civic issue", "meaning": "any other civic problem the municipality handles",
              "keywords": ("general administration", "zone", "ward")},
}

# Default response deadlines (hours) when a department has not set its own.
SLA_HOURS_BY_SEVERITY = {"high": 48, "medium": 120, "low": 240}


def category_guide() -> str:
    """One line per category, for AI prompts."""
    return "\n".join(f"- {key}: {value['meaning']}" for key, value in CATEGORIES.items())


def guess_categories(department_name: str) -> list[str]:
    """Keyword fallback when the AI is unavailable."""
    name = department_name.lower()
    found = [key for key, value in CATEGORIES.items() if key != "other" and any(k in name for k in value["keywords"])]
    if "engineering" in name:  # "Public Health Engineering" runs water and drains, not health services
        found = [k for k in found if k not in ("health", "animals", "sanitation")]
    return found
