"""Sets up Nagpur for a demo:
  1. imports Nagpur Municipal Corporation's REAL departments from nmcnagpur.gov.in with Olostep
     (about 10-30 credits the first time; cached afterwards)
  2. adds three clearly labelled [Sample] cases routed to those departments

    python scripts/seed_sample.py

Safe to run twice (skips samples that already exist). Needs OLOSTEP_API_KEY and GEMINI_API_KEY.
"""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import psycopg  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.pool import close_pool, open_pool  # noqa: E402
from app.services.directory import run_import  # noqa: E402

# title, category, severity, status, dept code, ownership confirmed, location, lat, lon, report text, scope items [(text, status)]
SAMPLES = [
    ("[Sample] Water logging at school entrance", "drainage", "high", "in_progress", "PUBLIC-HEALTH-ENGINEERING", True,
     "Govt. School, Dharampeth, Nagpur", 21.1395, 79.0710,
     "Water has been collecting near the school entrance for two days. Children walk through it.",
     [("Clear blocked drain at north gate", "verified"), ("Remove standing water at south gate", "open")]),
    ("[Sample] Streetlight not working", "light", "medium", "under_review", "ELECTRICAL", False,
     "Sitabuldi Main Road, Nagpur", 21.1458, 79.0882,
     "Streetlight outside the bus stop has been off for a week. The road is dark at night.",
     [("Replace faulty streetlight near bus stop", "open")]),
    ("[Sample] Garbage not collected for 3 days", "waste", "low", "new", None, False,
     "Sadar Bazaar, Nagpur", 21.1610, 79.0800,
     "Garbage heap near the market has not been collected for three days.",
     [("Clear garbage heap near market", "open")]),
]


async def main() -> None:
    settings = get_settings()
    if settings.database_url is None:
        sys.exit("DATABASE_URL is empty in backend/.env")
    async with await psycopg.AsyncConnection.connect(
        settings.database_url.get_secret_value(), prepare_threshold=None
    ) as conn:
        async with conn.transaction():
            cur = await conn.execute(
                """insert into public.jurisdictions (name, city, state, website, import_status)
                   values ('Nagpur Municipal Corporation', 'Nagpur', 'Maharashtra', 'https://www.nmcnagpur.gov.in/', 'pending')
                   on conflict (city, state) do update set name = excluded.name
                   returning id, import_status"""
            )
            jurisdiction_id, import_status = await cur.fetchone()

        if import_status != "ready":
            print("Importing Nagpur's departments from nmcnagpur.gov.in with Olostep (1-3 minutes)...")
            await open_pool()
            try:
                await run_import(jurisdiction_id)
            finally:
                await close_pool()

        async with conn.transaction():
            cur = await conn.execute(
                "select code, id from public.departments where jurisdiction_id = %s and active", (jurisdiction_id,))
            dept_ids: dict[str, object] = dict(await cur.fetchall())
            if not dept_ids:
                sys.exit("The department import failed; see the log above. Samples were not added.")

            added = 0
            for (title, category, severity, status, dept, confirmed, location, lat, lon, text, scope) in SAMPLES:
                cur = await conn.execute("select 1 from public.incidents where title = %s", (title,))
                if await cur.fetchone():
                    continue
                cur = await conn.execute(
                    """insert into public.incidents
                         (title, category, severity, status, jurisdiction_id, department_id, ownership_confirmed,
                          location_text, location, due_at)
                       values (%s, %s::public.issue_category, %s::public.severity, %s::public.incident_status,
                               %s, %s, %s, %s,
                               extensions.st_setsrid(extensions.st_makepoint(%s, %s), 4326)::extensions.geography,
                               now() + interval '5 days')
                       returning id""",
                    (title, category, severity, status, jurisdiction_id, dept_ids.get(dept) if dept else None,
                     confirmed, location, lon, lat),
                )
                incident_id = (await cur.fetchone())[0]
                await conn.execute(
                    """insert into public.reports (incident_id, title, description, description_redacted,
                                                   category_hint, location_text, location)
                       values (%s, %s, %s, %s, %s::public.issue_category, %s,
                               extensions.st_setsrid(extensions.st_makepoint(%s, %s), 4326)::extensions.geography)""",
                    (incident_id, title, text, text, category, location, lon, lat),
                )
                for description, scope_status in scope:
                    await conn.execute(
                        "insert into public.scope_items (incident_id, description, status) values (%s, %s, %s::public.scope_status)",
                        (incident_id, description, scope_status),
                    )
                added += 1
    print(f"Nagpur: {len(dept_ids)} official departments; {added} new sample case(s) added.")


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(main())
