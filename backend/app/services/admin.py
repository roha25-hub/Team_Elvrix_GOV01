"""Administrator tasks: cities and their department directories, departments, and staff.

Every change is written to the audit log ("Administrative change") with who made it.
Admins cannot change their own role or deactivate themselves (no accidental lock-out).
"""

from uuid import UUID

from pydantic import BaseModel, Field

from app.core.categories import Category
from app.core.config import get_settings
from app.core.security import CurrentUser
from app.db.pool import get_pool
from app.services.audit import record_audit
from app.services.case_actions import ActionError
from app.services.directory import schedule_import
from app.services.mailer import mask_email, normalize_email
from app.services.identity import clean_name, mask_phone, normalize_phone
from app.services.olostep import DisallowedUrl, ensure_allowed_url


# ------------------------------------------------------------------ inputs

class CityIn(BaseModel):
    city: str = Field(min_length=2, max_length=80)
    state: str = Field(min_length=2, max_length=80)
    website: str | None = Field(default=None, max_length=200)


class DepartmentIn(BaseModel):
    jurisdictionId: UUID
    name: str = Field(min_length=3, max_length=120)
    categories: list[Category] = Field(default_factory=list, max_length=10)
    slaHours: int | None = Field(default=None, ge=1, le=2160)
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=120)


class DepartmentPatch(BaseModel):
    categories: list[Category] | None = Field(default=None, max_length=10)
    slaHours: int | None = Field(default=None, ge=0, le=2160)   # 0 = use the default by priority
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=120)
    active: bool | None = None


class StaffIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=10, max_length=16)
    role: str = Field(pattern="^(officer|approver|admin)$")
    departmentId: UUID | None = None
    email: str | None = Field(default=None, max_length=120)   # sign-in codes go here


class StaffPatch(BaseModel):
    role: str | None = Field(default=None, pattern="^(officer|approver|admin)$")
    departmentId: UUID | None = None
    active: bool | None = None
    email: str | None = Field(default=None, max_length=120)


def _audit(user: CurrentUser, summary: str, ip: str | None, meta: dict | None = None):
    return record_audit("Administrative change", summary, actor_id=user.id, client_ip=ip, meta=meta)


# ------------------------------------------------------------------ overview & cities

async def overview() -> dict:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select j.id, j.name, j.city, j.state, j.website, j.import_status, j.import_error, j.ingested_at,
                      j.import_credits, j.helpline, j.grievance_url, j.zones, j.import_stage, j.import_log,
                      (select count(*) from public.departments d where d.jurisdiction_id = j.id and d.active) as departments,
                      (select count(*) from public.incidents i where i.jurisdiction_id = j.id and i.status <> 'closed') as open_cases,
                      (select count(*) from public.incidents i where i.jurisdiction_id = j.id and i.department_id is null
                         and i.status <> 'closed') as unrouted
               from public.jurisdictions j order by j.city""")
        cities = await cur.fetchall()
        cur = await conn.execute(
            """select
                 (select count(*) from public.incidents where status <> 'closed') as open_cases,
                 (select count(*) from public.incidents where status <> 'closed' and due_at < now()) as overdue,
                 (select count(*) from public.incidents where status = 'awaiting_approval') as awaiting_approval,
                 (select count(*) from public.profiles where role = 'citizen' and is_active) as citizens,
                 (select count(*) from public.profiles where role <> 'citizen' and is_active) as staff,
                 (select count(*) from public.llm_calls where at > now() - interval '1 day') as ai_calls_today,
                 (select coalesce(sum(import_credits), 0) from public.jurisdictions) as olostep_credits""")
        totals = await cur.fetchone()
    settings = get_settings()
    return {
        "totals": {**totals, "aiDailyLimit": settings.llm_daily_call_limit},
        "cities": [{
            "id": str(c["id"]), "name": c["name"], "city": c["city"], "state": c["state"], "website": c["website"],
            "status": c["import_status"], "error": c["import_error"],
            "importedAt": c["ingested_at"].isoformat() if c["ingested_at"] else None,
            "credits": c["import_credits"], "helpline": c["helpline"], "grievanceUrl": c["grievance_url"],
            "zones": c["zones"], "departments": c["departments"], "openCases": c["open_cases"], "unrouted": c["unrouted"],
            "stage": c["import_stage"], "log": c["import_log"][-12:],
        } for c in cities],
    }


async def add_city(user: CurrentUser, body: CityIn, ip: str | None) -> dict:
    website = None
    if body.website and body.website.strip():
        try:
            website = ensure_allowed_url(body.website.strip(), get_settings().olostep_domain_list)
        except DisallowedUrl as exc:
            raise ActionError(f"{exc}. Only official government websites can be imported.", 422)
    city, state = clean_name(body.city), clean_name(body.state)
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """insert into public.jurisdictions (name, city, state, website, import_status, requested_by)
               values (%s, %s, %s, %s, 'pending', %s)
               on conflict (city, state) do update set
                 website = coalesce(excluded.website, public.jurisdictions.website),
                 import_status = 'pending', import_error = null, requested_by = excluded.requested_by
               returning id""",
            (city, city, state, website, user.id))
        jurisdiction_id = (await cur.fetchone())["id"]
    schedule_import(jurisdiction_id)
    await _audit(user, f"Started department import for {city}, {state}", ip, {"website": website})
    return {"id": str(jurisdiction_id), "status": "pending"}


async def reimport(user: CurrentUser, jurisdiction_id: UUID, ip: str | None) -> dict:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """update public.jurisdictions set import_status = 'pending', import_error = null, requested_by = %s
               where id = %s and import_status <> 'running' returning city""", (user.id, jurisdiction_id))
        row = await cur.fetchone()
    if row is None:
        raise ActionError("City not found, or an import is already running.", 409)
    schedule_import(jurisdiction_id)
    await _audit(user, f"Re-imported departments for {row['city']}", ip)
    return {"id": str(jurisdiction_id), "status": "pending"}


# ------------------------------------------------------------------ departments

async def departments(jurisdiction_id: UUID) -> list[dict]:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select d.id, d.code, d.name, d.categories::text[] as categories, d.responsibilities, d.contact_phone,
                      d.contact_email, d.sla_hours, d.source_url, d.origin, d.active,
                      (select count(*) from public.profiles p where p.department_id = d.id and p.is_active) as staff,
                      (select count(*) from public.incidents i where i.department_id = d.id and i.status <> 'closed') as open_cases
               from public.departments d where d.jurisdiction_id = %s
               order by d.active desc, cardinality(d.categories) = 0, d.name""", (jurisdiction_id,))
        rows = await cur.fetchall()
    return [{"id": str(r["id"]), "code": r["code"], "name": r["name"], "categories": r["categories"],
             "responsibilities": r["responsibilities"], "phone": r["contact_phone"], "email": r["contact_email"],
             "slaHours": r["sla_hours"], "source": r["source_url"], "origin": r["origin"], "active": r["active"],
             "staff": r["staff"], "openCases": r["open_cases"]} for r in rows]


async def add_department(user: CurrentUser, body: DepartmentIn, ip: str | None) -> dict:
    from app.services.directory import department_code
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """insert into public.departments (jurisdiction_id, code, name, categories, sla_hours, contact_phone, contact_email, origin)
               values (%s, %s, %s, %s::public.issue_category[], %s, %s, %s, 'manual')
               on conflict (jurisdiction_id, code) do nothing returning id""",
            (body.jurisdictionId, department_code(body.name), clean_name(body.name), body.categories, body.slaHours,
             (body.phone or "").strip() or None, (body.email or "").strip().lower() or None))
        row = await cur.fetchone()
    if row is None:
        raise ActionError("A department with this name already exists in this city.", 409)
    await _audit(user, f"Added department {body.name}", ip)
    return {"id": str(row["id"])}


async def update_department(user: CurrentUser, department_id: UUID, body: DepartmentPatch, ip: str | None) -> None:
    changes = body.model_dump(exclude_unset=True)
    if not changes:
        return
    sets, values = [], []
    if "categories" in changes:
        sets.append("categories = %s::public.issue_category[]")
        values.append(changes["categories"] or [])
    if "slaHours" in changes:
        sets.append("sla_hours = %s")
        values.append(changes["slaHours"] or None)
    if "phone" in changes:
        sets.append("contact_phone = %s")
        values.append((changes["phone"] or "").strip() or None)
    if "email" in changes:
        sets.append("contact_email = %s")
        values.append((changes["email"] or "").strip().lower() or None)
    if "active" in changes and changes["active"] is not None:
        sets.append("active = %s")
        values.append(changes["active"])
    async with get_pool().connection() as conn:
        cur = await conn.execute(f"update public.departments set {', '.join(sets)} where id = %s returning name",
                                 (*values, department_id))
        row = await cur.fetchone()
    if row is None:
        raise ActionError("Department not found.", 404)
    await _audit(user, f"Updated department {row['name']}: {', '.join(changes)}", ip, {"changes": {k: str(v) for k, v in changes.items()}})


# ------------------------------------------------------------------ staff

async def staff() -> list[dict]:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select p.id, p.full_name, p.phone, p.email, p.role::text as role, p.is_active, p.department_id,
                      d.name as department, j.city,
                      (select max(s.created_at) from public.sessions s where s.user_id = p.id) as last_login
               from public.profiles p
               left join public.departments d on d.id = p.department_id
               left join public.jurisdictions j on j.id = d.jurisdiction_id
               where p.role <> 'citizen' and p.deleted_at is null
               order by p.is_active desc, p.role, p.full_name""")
        rows = await cur.fetchall()
    return [{"id": str(r["id"]), "name": r["full_name"], "phone": mask_phone(r["phone"]) if r["phone"] else None,
             "role": r["role"], "active": r["is_active"], "departmentId": str(r["department_id"]) if r["department_id"] else None,
             "department": r["department"], "city": r["city"],
             "email": mask_email(r["email"]) if r["email"] else None,
             "lastLogin": r["last_login"].isoformat() if r["last_login"] else None} for r in rows]


def _staff_email(value: str | None) -> str | None:
    if not (value or "").strip():
        return None
    try:
        return normalize_email(value or "")
    except ValueError as exc:
        raise ActionError(str(exc), 422) from exc


async def _email_free(conn, email: str | None, except_id: UUID | None = None) -> None:
    if email:
        cur = await conn.execute("select 1 from public.profiles where lower(email) = %s and id is distinct from %s",
                                 (email, except_id))
        if await cur.fetchone():
            raise ActionError("This email is already used by another account.", 409)


async def add_staff(user: CurrentUser, body: StaffIn, ip: str | None) -> dict:
    phone, name = normalize_phone(body.phone), clean_name(body.name)
    if body.role == "officer" and body.departmentId is None:
        raise ActionError("Choose the officer's department.", 422)
    department_id = body.departmentId if body.role == "officer" else None
    email = _staff_email(body.email)
    async with get_pool().connection() as conn:
        await _email_free(conn, email)
        cur = await conn.execute("select role::text as role from public.profiles where phone = %s", (phone,))
        existing = await cur.fetchone()
        if existing and existing["role"] == "citizen":
            raise ActionError("This number belongs to a citizen account. Staff need a separate official number.", 409)
        if existing:
            raise ActionError("A staff account with this number already exists. Edit it in the staff list instead.", 409)
        cur = await conn.execute(
            """insert into public.profiles (phone, full_name, role, department_id, email)
               values (%s, %s, %s::public.app_role, %s, %s) returning id""", (phone, name, body.role, department_id, email))
        staff_id = (await cur.fetchone())["id"]
    await _audit(user, f"Created staff account {name} ({mask_phone(phone)}) as {body.role}", ip)
    return {"id": str(staff_id)}


async def update_staff(user: CurrentUser, staff_id: UUID, body: StaffPatch, ip: str | None) -> None:
    changes = body.model_dump(exclude_unset=True)
    if staff_id == user.id and ("role" in changes or changes.get("active") is False):
        raise ActionError("You cannot change your own role or deactivate yourself.", 409)
    async with get_pool().connection() as conn:
        async with conn.transaction():
            cur = await conn.execute(
                "select full_name, role::text as role, department_id from public.profiles where id = %s and role <> 'citizen' for update",
                (staff_id,))
            current = await cur.fetchone()
            if current is None:
                raise ActionError("Staff account not found.", 404)
            role = changes.get("role") or current["role"]
            department_id = changes["departmentId"] if "departmentId" in changes else current["department_id"]
            if role != "officer":
                department_id = None
            elif department_id is None:
                raise ActionError("Officers need a department.", 422)
            active = changes.get("active")
            if "email" in changes:
                email = _staff_email(changes["email"])
                await _email_free(conn, email, staff_id)
                await conn.execute("update public.profiles set email = %s, email_verified_at = null where id = %s",
                                   (email, staff_id))
            await conn.execute(
                """update public.profiles set role = %s::public.app_role, department_id = %s,
                          is_active = coalesce(%s, is_active) where id = %s""",
                (role, department_id, active, staff_id))
            if active is False or role != current["role"] or department_id != current["department_id"]:
                # permissions changed: force a fresh sign-in
                await conn.execute("update public.sessions set revoked_at = now() where user_id = %s and revoked_at is null", (staff_id,))
    await _audit(user, f"Updated staff account {current['full_name']}: {', '.join(changes)}", ip,
                 {"changes": {k: str(v) for k, v in changes.items()}})
