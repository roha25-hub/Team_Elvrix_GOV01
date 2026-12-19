"""Complaint categories - one list used by the API, the AI prompts and the directory importer.
Must match the database enum `issue_category` and the frontend's utils/categories.ts."""

from typing import Literal

Category = Literal["road", "water", "drainage", "light", "waste", "park", "sanitation", "encroachment", "animals", "other"]

CATEGORIES: dict[str, dict] = {
    "road": {"label": "Roads & footpaths", "meaning": "potholes, damaged roads or footpaths, broken speed breakers, road cave-ins",
             "keywords": ("public work", "pwd", "road", "hot mix", "engineering")},
    "water": {"label": "Water supply", "meaning": "no water, low pressure, pipeline leaks, contaminated or dirty tap water",
              "keywords": ("water", "jal", "public health engineering", "phe")},
    "drainage": {"label": "Drainage & sewage", "meaning": "blocked drains, sewage overflow, open manholes, waterlogging after rain",
                 "keywords": ("drain", "sewer", "sewage", "public health engineering", "phe", "public work")},
    "light": {"label": "Street lights", "meaning": "street lights not working, damaged poles, exposed wires",
              "keywords": ("electric", "light", "lighting")},
    "waste": {"label": "Garbage & waste", "meaning": "garbage not collected, overflowing bins, illegal dumping, burning garbage",
              "keywords": ("solid waste", "swm", "sanitation", "conservancy", "cleaning")},
    "park": {"label": "Parks & trees", "meaning": "parks, gardens, fallen or dangerous trees, tree trimming",
             "keywords": ("garden", "park", "tree", "horticulture", "environment")},
    "sanitation": {"label": "Public health & toilets", "meaning": "public toilets, mosquito breeding, dead animals, unhygienic food stalls",
                   "keywords": ("health", "sanitation", "toilet", "malaria")},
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
    return [key for key, value in CATEGORIES.items() if key != "other" and any(k in name for k in value["keywords"])]
