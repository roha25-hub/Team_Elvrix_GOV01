"""Phone OTP registration and sign-in (OWASP ASVS V2 / V3).

* 6-digit code from a cryptographic RNG, valid 5 minutes, single use.
* Stored only as an HMAC hash; compared in constant time.
* Max 5 wrong attempts per code; max 3 codes per number per 10 minutes, 10 per day.
* Sign-in answers the same way whether or not the number is registered
  (no account enumeration).
* Aadhaar: checksum-validated, stored only as a keyed hash + last 4 digits.
"""

import secrets
from datetime import datetime
from uuid import UUID, uuid4

from psycopg.types.json import Jsonb

from app.core.config import get_settings
from app.core.crypto import keyed_hash, safe_equals
from app.core.security import session_expiry
from app.db.pool import get_pool
from app.services.identity import clean_name, mask_aadhaar, mask_phone, normalize_aadhaar, normalize_phone
from app.services.sms import send_otp


class AuthError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def public_user(row: dict) -> dict:
    return {
        "id": str(row["id"]),
        "name": row["full_name"],
        "phone": mask_phone(row["phone"]),
        "aadhaar": mask_aadhaar(row.get("aadhaar_last4")),
        "role": row["role"],
        "department": row.get("department_name"),
    }


async def request_otp(*, purpose: str, phone_raw: str, name: str | None, aadhaar_raw: str | None, client_ip: str | None) -> dict:
    settings = get_settings()
    phone = normalize_phone(phone_raw)
    payload = None

    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select count(*) filter (where created_at > now() - interval '10 minutes') as recent,
                      count(*) as today
               from public.otp_challenges where phone = %s and created_at > now() - interval '24 hours'""",
            (phone,),
        )
        usage = await cur.fetchone()
        if usage["recent"] >= 3 or usage["today"] >= 10:
            raise AuthError("Too many codes requested for this number. Please wait 10 minutes.", 429)

        cur = await conn.execute("select id, is_active from public.profiles where phone = %s", (phone,))
        existing = await cur.fetchone()

        if purpose == "register":
            full_name = clean_name(name or "")
            aadhaar = normalize_aadhaar(aadhaar_raw or "")
            if existing:
                raise AuthError("This mobile number is already registered. Please sign in instead.", 409)
            aadhaar_hash = keyed_hash("aadhaar", aadhaar)
            cur = await conn.execute("select 1 from public.profiles where aadhaar_hash = %s", (aadhaar_hash,))
            if await cur.fetchone():
                raise AuthError("This Aadhaar number is already linked to another account.", 409)
            payload = {"name": full_name, "aadhaar_hash": aadhaar_hash, "aadhaar_last4": aadhaar[-4:]}
            deliver = True
        else:
            deliver = bool(existing and existing["is_active"])

        challenge_id = uuid4()
        code = f"{secrets.randbelow(1_000_000):06d}"
        await conn.execute(
            """insert into public.otp_challenges (id, phone, purpose, code_hash, payload, expires_at, client_ip)
               values (%s, %s, %s, %s, %s, now() + make_interval(mins => %s), %s::inet)""",
            (challenge_id, phone, purpose, keyed_hash("otp", f"{challenge_id}:{code}"),
             Jsonb(payload) if payload else None, settings.otp_ttl_minutes, client_ip),
        )

    if deliver:
        await send_otp(phone, code)

    result = {
        "challengeId": str(challenge_id),
        "phone": mask_phone(phone),
        "expiresInSeconds": settings.otp_ttl_minutes * 60,
    }
    if settings.show_dev_otp:
        if deliver:
            result["devCode"] = code
        else:
            result["devNote"] = "Development hint: no active account uses this number, so no code was sent."
    return result


async def verify_otp(*, challenge_id: str, code: str, client_ip: str | None, user_agent: str | None) -> tuple[dict, UUID, datetime]:
    settings = get_settings()
    try:
        cid = UUID(challenge_id)
    except ValueError:
        raise AuthError("This code has expired. Request a new one.")
    code = (code or "").strip()

    wrong_code = False
    async with get_pool().connection() as conn:
        async with conn.transaction():
            cur = await conn.execute(
                """select id, phone, purpose, code_hash, payload, attempts, consumed_at, expires_at > now() as live
                   from public.otp_challenges where id = %s for update""",
                (cid,),
            )
            challenge = await cur.fetchone()
            if challenge is None or challenge["consumed_at"] is not None or not challenge["live"]:
                raise AuthError("This code has expired. Request a new one.")
            if challenge["attempts"] >= settings.otp_max_attempts:
                raise AuthError("Too many incorrect attempts. Request a new code.", 429)

            if not (len(code) == 6 and code.isdigit() and safe_equals(keyed_hash("otp", f"{cid}:{code}"), challenge["code_hash"])):
                await conn.execute("update public.otp_challenges set attempts = attempts + 1 where id = %s", (cid,))
                wrong_code = True
            else:
                await conn.execute("update public.otp_challenges set consumed_at = now() where id = %s", (cid,))
                phone = challenge["phone"]
                if challenge["purpose"] == "register":
                    details = challenge["payload"] or {}
                    cur = await conn.execute(
                        """insert into public.profiles (phone, full_name, aadhaar_hash, aadhaar_last4, phone_verified_at, role)
                           values (%s, %s, %s, %s, now(), 'citizen')
                           on conflict do nothing
                           returning id""",
                        (phone, details.get("name"), details.get("aadhaar_hash"), details.get("aadhaar_last4")),
                    )
                    if await cur.fetchone() is None:
                        raise AuthError("This number or Aadhaar is already registered. Please sign in.", 409)
                else:
                    await conn.execute("update public.profiles set phone_verified_at = now() where phone = %s and is_active", (phone,))

                cur = await conn.execute(
                    """select p.id, p.full_name, p.phone, p.aadhaar_last4, p.role::text as role, d.name as department_name
                       from public.profiles p left join public.departments d on d.id = p.department_id
                       where p.phone = %s and p.is_active""",
                    (phone,),
                )
                user = await cur.fetchone()
                if user is None:
                    raise AuthError("Incorrect code.")
                expires_at = session_expiry()
                cur = await conn.execute(
                    """insert into public.sessions (user_id, expires_at, client_ip, user_agent)
                       values (%s, %s, %s::inet, %s) returning id""",
                    (user["id"], expires_at, client_ip, (user_agent or "")[:300] or None),
                )
                session_id = (await cur.fetchone())["id"]

    if wrong_code:
        raise AuthError("Incorrect code. Check the SMS and try again.")
    return public_user(user), session_id, expires_at


async def revoke_session(session_id: UUID) -> None:
    async with get_pool().connection() as conn:
        await conn.execute("update public.sessions set revoked_at = now() where id = %s and revoked_at is null", (session_id,))
