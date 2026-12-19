"""Create or update a government staff account. Staff cannot self-register;
public registration always creates a citizen.

    python scripts/create_staff.py --name "Asha Patil" --phone 98XXXXXXXX --role officer --department PUBLIC-HEALTH-ENGINEERING
    python scripts/create_staff.py --demo      # four demo accounts for local testing

Roles: officer (needs --department code), approver, admin.
Department codes come from the imported directory (Admin console -> Cities, or the departments table),
e.g. PUBLIC-HEALTH-ENGINEERING, ELECTRICAL, PUBLIC-WORK, SOLID-WASTE-MANAGEMENT in Nagpur.
Easier: create staff in the Admin console (/admin) instead of this script.
"""

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import psycopg  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.services.identity import clean_name, normalize_phone  # noqa: E402

DEMO = [
    ("Public Health Engineering Officer", "9000000001", "officer", "PUBLIC-HEALTH-ENGINEERING"),
    ("Electrical Department Officer", "9000000002", "officer", "ELECTRICAL"),
    ("Approving Official", "9000000003", "approver", None),
    ("System Administrator", "9000000004", "admin", None),
]


async def upsert(conn, name: str, phone_raw: str, role: str, department_code: str | None, city: str) -> str:
    phone = normalize_phone(phone_raw)
    name = clean_name(name)
    department_id = None
    if role == "officer":
        if not department_code:
            raise SystemExit("Officers need --department")
        cur = await conn.execute(
            """select d.id from public.departments d join public.jurisdictions j on j.id = d.jurisdiction_id
               where upper(d.code) = upper(%s) and lower(j.city) = lower(%s)""",
            (department_code, city))
        row = await cur.fetchone()
        if row is None:
            raise SystemExit(f"No department {department_code} in {city}. Run scripts/seed_sample.py (imports Nagpur) first.")
        department_id = row[0]
    await conn.execute(
        """insert into public.profiles (phone, full_name, role, department_id, phone_verified_at)
           values (%s, %s, %s::public.app_role, %s, null)
           on conflict (phone) do update set full_name = excluded.full_name, role = excluded.role,
                                             department_id = excluded.department_id, is_active = true""",
        (phone, name, role, department_id))
    return f"{name:26} {phone}  {role:9} {department_code or ''}"


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--name")
    parser.add_argument("--phone")
    parser.add_argument("--role", choices=["officer", "approver", "admin"])
    parser.add_argument("--department")
    parser.add_argument("--city", default="Nagpur")
    parser.add_argument("--demo", action="store_true")
    args = parser.parse_args()

    settings = get_settings()
    async with await psycopg.AsyncConnection.connect(settings.database_url.get_secret_value(), prepare_threshold=None) as conn:
        async with conn.transaction():
            if args.demo:
                for name, phone, role, dept in DEMO:
                    print(await upsert(conn, name, phone, role, dept, args.city))
            else:
                if not (args.name and args.phone and args.role):
                    parser.error("--name, --phone and --role are required (or use --demo)")
                print(await upsert(conn, args.name, args.phone, args.role, args.department, args.city))
    print("Done. Staff sign in at /login with their phone number + OTP.")


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(main())
