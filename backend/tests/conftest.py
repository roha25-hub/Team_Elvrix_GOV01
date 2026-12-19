"""Tests run without real keys or a database: blank env values override backend/.env."""

import os

for name in ("DATABASE_URL", "DEV_FAKE_ROLE", "GEMINI_API_KEY", "GROQ_API_KEY", "OLOSTEP_API_KEY"):
    os.environ[name] = ""
os.environ["APP_ENV"] = "development"
