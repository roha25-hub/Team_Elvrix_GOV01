"""A citizen's own data (Digital Personal Data Protection Act, 2023).

export  - everything we hold about the signed-in citizen, as JSON (right to access)
delete  - erases the account's personal data (right to erasure):
            * name, phone number and Aadhaar fingerprint are removed; the account cannot sign in
            * report descriptions are replaced by their redacted copy (phone numbers etc. removed)
            * the public-interest record stays: the case, its location and history are kept so the
              department's work remains accountable, but are no longer linked to a person
            * notifications and sessions are deleted
"""

from uuid import UUID

from app.core.security import CurrentUser
from app.db.pool import get_pool
from app.services.audit import record_audit
from app.services.case_actions import ActionError
from app.services.identity import mask_aadhaar


async def export(user: CurrentUser) -> dict:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select full_name, phone, aadhaar_last4, role::text as role, created_at, phone_verified_at
               from public.profiles where id = %s""", (user.id,))
        profile = await cur.fetchone()
        cur = await conn.execute(
            """select i.ref, r.title, r.description, r.location_text, r.category_hint::text as category, r.created_at,
                      r.photo_id is not null as has_photo, i.status::text as case_status
               from public.reports r left join public.incidents i on i.id = r.incident_id
               where r.reporter_id = %s order by r.created_at""", (user.id,))
        reports = await cur.fetchall()
        cur = await conn.execute(
            """select i.ref, d.reason, d.created_at, d.status::text as status from public.disputes d
               join public.incidents i on i.id = d.incident_id where d.citizen_id = %s order by d.created_at""", (user.id,))
        disputes = await cur.fetchall()
        cur = await conn.execute(
            "select created_at, expires_at, revoked_at, user_agent from public.sessions where user_id = %s order by created_at desc limit 50",
            (user.id,))
        sessions = await cur.fetchall()

    def iso(v):
        return v.isoformat() if hasattr(v, "isoformat") else v

    return {
        "about": "Personal data held by CivicResolve for this account. Aadhaar is never stored in full: only the last 4 digits "
                 "and a one-way fingerprint used to stop duplicate accounts.",
        "profile": {"name": profile["full_name"], "phone": profile["phone"], "aadhaar": mask_aadhaar(profile["aadhaar_last4"]),
                    "role": profile["role"], "registeredAt": iso(profile["created_at"]),
                    "phoneVerifiedAt": iso(profile["phone_verified_at"])},
        "reports": [{k: iso(v) for k, v in r.items()} for r in reports],
        "disputes": [{k: iso(v) for k, v in d.items()} for d in disputes],
        "signIns": [{k: iso(v) for k, v in s.items()} for s in sessions],
    }


async def delete(user: CurrentUser, client_ip: str | None) -> None:
    if user.role != "citizen":
        raise ActionError("Staff accounts are closed by an administrator.", 403)
    user_id: UUID = user.id
    async with get_pool().connection() as conn:
        async with conn.transaction():
            await conn.execute(
                "update public.reports set description = coalesce(description_redacted, '[removed]') where reporter_id = %s",
                (user_id,))
            await conn.execute("update public.reports set reporter_id = null where reporter_id = %s", (user_id,))
            await conn.execute("update public.disputes set citizen_id = null where citizen_id = %s", (user_id,))
            await conn.execute("delete from public.notifications where user_id = %s", (user_id,))
            await conn.execute("delete from public.sessions where user_id = %s", (user_id,))
            await conn.execute(
                """update public.profiles set full_name = 'Deleted account', phone = null, aadhaar_hash = null,
                          aadhaar_last4 = null, is_active = false, deleted_at = now() where id = %s""", (user_id,))
    await record_audit("Account deleted", "A citizen deleted their account (personal data erased)", actor_id=user_id,
                       client_ip=client_ip)


def require_citizen_session(user: CurrentUser) -> None:
    if user.id is None:
        raise ActionError("Sign in to manage your account.", 401)
