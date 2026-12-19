"""Citizen actions: report an issue (runs the intake agent) and dispute a resolution."""

from pydantic import BaseModel, Field

from app.agents.intake import ReportRejected, run_intake
from app.agents.recorder import add_event, save_steps, step
from app.core.categories import SLA_HOURS_BY_SEVERITY
from app.core.security import CurrentUser
from app.db.pool import get_pool
from app.schemas.grievance import Category
from app.services.audit import record_audit
from app.services.case_actions import ActionError
from app.services.media import clean_image, decode_data_url, store_photo
from app.services.notifications import notify_approvers, notify_department


class ReportIn(BaseModel):
    title: str = Field(min_length=3, max_length=100)
    location: str = Field(min_length=3, max_length=120)
    description: str = Field(min_length=5, max_length=1500)
    category: Category
    photo: str | None = Field(default=None, max_length=8_000_000)


class DisputeIn(BaseModel):
    reason: str = Field(min_length=1, max_length=1500)
    photo: str | None = Field(default=None, max_length=8_000_000)


async def submit_report(user: CurrentUser, body: ReportIn) -> dict:
    if body.photo:
        clean_image(decode_data_url(body.photo))  # reject a bad photo before any AI work
    try:
        return await run_intake(
            user_id=user.id, title=body.title.strip(), description=body.description.strip(),
            category=body.category, location=body.location.strip(), photo=body.photo,
        )
    except ReportRejected as exc:
        await record_audit("Invalid input", f"Intake agent stopped a report: {exc}"[:1000], actor_id=user.id)
        raise ActionError(str(exc), 422) from exc


async def dispute(user: CurrentUser, ref: str, body: DisputeIn) -> None:
    reason = body.reason.strip()
    if not reason:
        raise ActionError("Enter the reason for your dispute.", 422)
    async with get_pool().connection() as conn:
        async with conn.transaction():
            cur = await conn.execute(
                """select i.id, i.ref, i.status::text as status, i.department_id, i.severity::text as severity
                   from public.incidents i
                   where i.ref = %s and exists (select 1 from public.reports r
                                                where r.incident_id = i.id and r.reporter_id = %s)
                   for no key update of i""",
                (ref, user.id))
            case = await cur.fetchone()
            if case is None:
                raise ActionError("Case not found.", 404)
            if case["status"] not in ("closed", "awaiting_approval"):
                raise ActionError("This resolution is no longer open to dispute.", 409)
            photo_id = None
            if body.photo:
                photo_id, _ = await store_photo(conn, body.photo, user.id)
            await conn.execute(
                "insert into public.disputes (incident_id, citizen_id, reason, photo_id) values (%s, %s, %s, %s)",
                (case["id"], user.id, reason, photo_id))
            await conn.execute("update public.scope_items set status = 'open' where incident_id = %s and status = 'proposed'", (case["id"],))
            await conn.execute(
                "insert into public.scope_items (incident_id, description) values (%s, 'Inspect the location and verify the repair again')",
                (case["id"],))
            await conn.execute(
                """update public.incidents set status = 'reopened', approved_by = null, approved_at = null,
                          reopening_requested = false, version = version + 1, escalation_level = 0, escalated_at = null,
                          due_at = now() + make_interval(hours => %s) where id = %s""",
                (SLA_HOURS_BY_SEVERITY.get(case["severity"] or "medium", 120), case["id"]))
            await add_event(conn, case["id"], "Citizen", "Resolution disputed. Case reopened for another review.", user.id)
            await save_steps(conn, case["id"], [
                step("evidence", "Blocked", f"Citizen disputed the resolution: {reason[:300]} New verification required."),
            ])
            await notify_department(conn, case["department_id"], case["id"], f"{case['ref']} disputed by the citizen", reason[:300])
            await notify_approvers(conn, case["id"], f"{case['ref']} reopened by a dispute", reason[:300])
