"""Checks that every key in backend/.env works, without printing any secret.

    python scripts/check_setup.py             # database + Gemini model list (free, no quota used)
    python scripts/check_setup.py --llm       # + one tiny Gemini call (uses 1 request)
    python scripts/check_setup.py --olostep   # + one Olostep scrape (uses 1 credit)
"""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402


def ok(name: str, detail: str) -> None:
    print(f"  [OK]   {name}: {detail}")


def fail(name: str, detail: str) -> None:
    print(f"  [FAIL] {name}: {detail}")


async def check_database(settings) -> None:
    if settings.database_url is None:
        return fail("Database", "DATABASE_URL is empty")
    import psycopg

    try:
        async with await psycopg.AsyncConnection.connect(
            settings.database_url.get_secret_value(), prepare_threshold=None, connect_timeout=15
        ) as conn:
            cur = await conn.execute(
                "select current_user, extensions.postgis_lib_version(), "
                "(select count(*) from information_schema.tables where table_schema = 'public')"
            )
            user, postgis, tables = await cur.fetchone()
        ok("Database", f"connected as {user}, PostGIS {postgis}, {tables} tables visible")
    except Exception as exc:
        fail("Database", type(exc).__name__ + ": " + str(exc).splitlines()[0][:200])


async def check_gemini(settings, live: bool) -> None:
    if settings.gemini_api_key is None:
        return fail("Gemini", "GEMINI_API_KEY is empty")
    from google import genai

    try:
        client = genai.Client(api_key=settings.gemini_api_key.get_secret_value())
        available = []
        async for model in await client.aio.models.list():
            actions = getattr(model, "supported_actions", None) or []
            if "generateContent" in actions:
                available.append((model.name or "").removeprefix("models/"))
        ok("Gemini", f"key works; {len(available)} models can generate content")
        for name in settings.gemini_model_list:
            mark = "available" if name in available else "NOT AVAILABLE for this key - change GEMINI_MODELS"
            print(f"         chain: {name} -> {mark}")
        flash = sorted(n for n in available if "flash" in n)
        print("         flash models for this key:", ", ".join(flash[:15]) or "(none)")
    except Exception as exc:
        return fail("Gemini", type(exc).__name__ + ": " + str(exc)[:200])

    if not live:
        print("  [SKIP] Gemini live call: run with --llm to test (uses 1 request)")
        return
    try:
        response = await client.aio.models.generate_content(
            model=settings.gemini_model_list[0], contents="Reply with the single word: ready"
        )
        usage = response.usage_metadata
        ok("Gemini live call", f"{settings.gemini_model_list[0]} replied '{(response.text or '').strip()[:20]}' "
           f"({getattr(usage, 'total_token_count', '?')} tokens)")
    except Exception as exc:
        fail("Gemini live call", type(exc).__name__ + ": " + str(exc)[:200])


async def check_olostep(settings) -> None:
    if settings.olostep_api_key is None:
        return fail("Olostep", "OLOSTEP_API_KEY is empty")
    import httpx

    try:
        async with httpx.AsyncClient(
            base_url=settings.olostep_base_url,
            headers={"Authorization": f"Bearer {settings.olostep_api_key.get_secret_value()}"},
            timeout=90,
        ) as http:
            response = await http.post("/v1/scrapes", json={"url_to_scrape": "https://www.india.gov.in/", "formats": ["markdown"]})
        if response.status_code >= 400:
            return fail("Olostep", f"HTTP {response.status_code}")
        data = response.json()
        length = len((data.get("result") or {}).get("markdown_content") or "")
        ok("Olostep", f"scrape works ({length} chars of markdown, credits used: {data.get('credits_consumed', '?')})")
    except Exception as exc:
        fail("Olostep", type(exc).__name__ + ": " + str(exc)[:200])


async def main() -> None:
    settings = get_settings()
    print(f"CivicResolve setup check (APP_ENV={settings.app_env})")
    await check_database(settings)
    await check_gemini(settings, live="--llm" in sys.argv)
    if "--olostep" in sys.argv:
        await check_olostep(settings)
    else:
        print("  [SKIP] Olostep: run with --olostep to test (uses 1 credit)")


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(main())
