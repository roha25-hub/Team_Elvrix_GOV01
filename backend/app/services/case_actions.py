"""Officer / approver decisions on a case - the server-side state machine.

Every decision is checked for:
  * role         - approve/reject need an approver; everything else an officer
  * department   - officers may only act on their own department's cases
  * freshness    - `revision` must equal the number of history entries the officer saw
                   (stops two officers overwriting each other)
  * state        - the action must be valid for the case's current status
Rejected attempts are written to the audit log.
"""

import logging
from typing import Literal
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from app.agents.evidence import run_evidence
from app.agents.handover import write_handover
from app.agents.recorder import add_event, save_steps, step
from app.core.security import CurrentUser
from app.db.pool import get_pool
from app.services.assignment import assign_officer
from app.services.audit import record_audit
from app.services.media import store_photo
from app.services.notifications import notify_approvers, notify_department, notify_reporters

logger = logging.getLogger(__name__)
Decision = Literal["claim", "accept", "transfer", "request", "propose", "approve", "reject", "review", "recommend"]
APPROVER_ONLY = {"approve", "reject"}
NOTE_OPTIONAL = {"claim", "accept", "approve"}


class OfficerActionIn(BaseModel):
    id: str = Field(max_length=40)
    revision: int = Field(ge=0)
    type: Decision
    note: str = Field(default="", max_length=800)
    department: str | None = Field(default=None, max_length=120)
    photo: str | None = Field(default=None, max_length=8_000_000)
    verified: bool = False
    # the officer's phone GPS when submitting a resolution (optional; checked against the case location)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class ActionError(Exception):
    def __init__(self, message: str, status_code: int = 409) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def allowed_actions(case: dict) -> set[str]:
    """Same rules as the frontend's features/officer/model.ts `allowed()`."""
    status = case["status"]
    if status == "closed":
        return set() if case["reopening_requested"] else {"recommend"}
    result: set[str] = set()
    if case["assignee_id"] is None:
        result.add("claim")
    if not case["ownership_confirmed"]:
        result.add("accept")
    elif status == "reopened":
        result.add("review")
    elif status == "awaiting_approval":
        result |= {"approve", "reject", "request"}
    else:
        result |= {"propose", "request"}
    result.add("transfer")
    return result


async def _reject(user: CurrentUser, case_id: UUID | None, ip: str | None, message: str, status_code: int, kind="Transition rejected"):
    await record_audit(kind, message, actor_id=user.id, incident_id=case_id, client_ip=ip)
    raise ActionError(message, status_code)


async def perform(user: CurrentUser, ref: str, action: OfficerActionIn, client_ip: str | None) -> None:
    if user.id is None:
        raise ActionError("Sign in with a staff account to record decisions.", 401)
    if action.type in APPROVER_ONLY and not user.at_least("approver"):
        await _reject(user, None, client_ip, f"{user.role} attempted {action.type} on {ref}", 403, "Authorization denied")
    note = action.note.strip()
    if action.type not in NOTE_OPTIONAL and not note:
        raise ActionError("Enter a reason or findings.", 422)

    evidence_job: dict | None = None
    async with get_pool().connection() as conn:
        async with conn.transaction():
            cur = await conn.execute(
                """select i.id, i.ref, i.title, i.summary, i.status::text as status, i.ownership_confirmed, i.severity::text as severity,
                          i.assignee_id, i.department_id, i.jurisdiction_id, i.location_text, i.reopening_requested,
                          d.name as department_name,
                          (select count(*) from public.case_events ce where ce.incident_id = i.id) as revision,
                          (select r.photo_id from public.reports r where r.incident_id = i.id and r.photo_id is not null
                             and r.photo_check is distinct from 'mismatch'
                             order by r.created_at limit 1) as report_photo_id,
                          (select ev.verdict::text from public.evidence ev where ev.incident_id = i.id
                             order by ev.submitted_at desc limit 1) as last_verdict
                   from public.incidents i left join public.departments d on d.id = i.department_id
                   where i.ref = %s for no key update of i""",
                (ref,),
            )
            case = await cur.fetchone()
            if case is None:
                raise ActionError("Case not found.", 404)
            if user.role == "officer" and case["department_id"] is not None and case["department_id"] != user.department_id:
                await _reject(user, case["id"], client_ip, f"Officer outside {case['department_name']} attempted {action.type} on {ref}", 403, "Authorization denied")
            if action.revision != case["revision"]:
                await _reject(user, case["id"], client_ip, f"Stale {action.type} on {ref} (saw {action.revision}, now {case['revision']})",
                              409)
            if action.type not in allowed_actions(case):
                await _reject(user, case["id"], client_ip, f"{action.type} is not allowed while {ref} is {case['status']}", 409)

            handler = _HANDLERS[action.type]
            evidence_job = await handler(conn, user, case, action, note)
            await conn.execute("update public.incidents set version = version + 1 where id = %s", (case["id"],))

    if evidence_job:  # runs after commit, so the evidence row exists
        try:
            await run_evidence(**evidence_job)
        except Exception:
            logger.exception("Evidence agent failed for %s", ref)
            await record_audit("Execution failed", f"Evidence check failed for {ref}", incident_id=evidence_job["incident_id"])
            async with get_pool().connection() as conn:
                await save_steps(conn, evidence_job["incident_id"], [
                    step("evidence", "Failed", "Automatic evidence check failed. The official must review the evidence manually.",
                         retry="Submit the evidence again to re-run the check."),
                    step("approval", "Pending", "Waiting for an authorised official to approve or return the case."),
                ])


# ------------------------------------------------------------------ handlers

def _point(prefix: str) -> str:
    """SQL for an optional point from %(<prefix>_lat)s / %(<prefix>_lon)s (null when not given)."""
    return (f"case when %({prefix}_lat)s::float8 is null then null else extensions.st_setsrid("
            f"extensions.st_makepoint(%({prefix}_lon)s::float8, %({prefix}_lat)s::float8), 4326)::extensions.geography end")


def _with_note(message: str, note: str) -> str:
    return f"{message} {note}" if note else message


async def _claim(conn, user, case, action, note):
    await conn.execute("update public.incidents set assignee_id = %s where id = %s", (user.id, case["id"]))
    await add_event(conn, case["id"], "Official", f"Assigned to {user.display_name}.", user.id)


async def _accept(conn, user, case, action, note):
    department_id, department_name = case["department_id"], case["department_name"]
    if department_id is None:
        if user.department_id is None:
            raise ActionError("This case has no department yet. Transfer it to a department first.", 422)
        department_id, department_name = user.department_id, user.department_name
    new_status = "in_progress" if case["status"] in ("new", "under_review") else case["status"]
    await conn.execute(
        """update public.incidents set ownership_confirmed = true, department_id = %s,
                  status = %s::public.incident_status where id = %s""",
        (department_id, new_status, case["id"]))
    await conn.execute("update public.ownership_transfers set accepted_at = now() where incident_id = %s and accepted_at is null", (case["id"],))
    await add_event(conn, case["id"], "Department", _with_note(f"{department_name} accepted ownership.", note), user.id)
    await notify_reporters(conn, case["id"], f"{case['ref']}: department confirmed",
                           f"{department_name} accepted your case and will carry out the work.")
    await save_steps(conn, case["id"], [step("ownership", "Completed", f"{department_name} confirmed ownership ({user.display_name}).")])


async def _transfer(conn, user, case, action, note):
    cur = await conn.execute(
        """select id, name from public.departments
           where lower(name) = lower(%s) and (%s::uuid is null or jurisdiction_id = %s::uuid) limit 1""",
        (action.department or "", case["jurisdiction_id"], case["jurisdiction_id"]))
    target = await cur.fetchone()
    if target is None or target["id"] == case["department_id"]:
        raise ActionError("Choose another department from the list.", 422)

    cur = await conn.execute("select description, status::text as status from public.scope_items where incident_id = %s order by created_at", (case["id"],))
    scope = await cur.fetchall()
    open_work = [s["description"] for s in scope if s["status"] in ("open", "rejected", "proposed")]
    facts = (f"{case['ref']}: {case['title']} at {case['location_text']}.\n"
             f"Summary: {case['summary'] or case['title']}\nCurrent status: {case['status']}; "
             f"ownership {'confirmed' if case['ownership_confirmed'] else 'unconfirmed'} by {case['department_name'] or 'no department'}.")
    handover = await write_handover(incident_id=case["id"], facts=facts, open_work=open_work, reason=note)

    if case["status"] == "awaiting_approval":
        await conn.execute("update public.scope_items set status = 'open' where incident_id = %s and status = 'proposed'", (case["id"],))
        await conn.execute("insert into public.scope_items (incident_id, description) values (%s, 'Reinspect the previous resolution')", (case["id"],))
    new_status = "reopened" if case["status"] == "reopened" else "in_progress"
    await conn.execute(
        """update public.incidents set department_id = %s, ownership_confirmed = true, assignee_id = null,
                  status = %s::public.incident_status where id = %s""",
        (target["id"], new_status, case["id"]))
    await conn.execute(
        """insert into public.ownership_transfers (incident_id, from_department_id, to_department_id, reason, handover_note, transferred_by)
           values (%s, %s, %s, %s, %s, %s)""",
        (case["id"], case["department_id"], target["id"], note, Jsonb(handover), user.id))
    await add_event(conn, case["id"], "Official",
                    _with_note(f"Transferred from {case['department_name'] or 'unassigned'} to {target['name']}.", note), user.id)
    await add_event(conn, case["id"], "Agent", f"Hand-over note for {target['name']}: {handover['summary']}")
    if await assign_officer(conn, case["id"], target["id"]) is None:
        await notify_department(conn, target["id"], case["id"], f"Case {case['ref']} transferred to you",
                                f"From {case['department_name'] or 'unassigned'}: {note}. A hand-over note is attached.")
    await notify_reporters(conn, case["id"], f"{case['ref']}: moved to {target['name']}",
                           f"Your case was passed to {target['name']}, which is responsible for this work.")
    await save_steps(conn, case["id"], [
        step("routing", "Completed", f"Re-routed to {target['name']} by {user.display_name}. Hand-over note prepared.",
             tool="Gemini" if handover["ai"] else None, evidence="; ".join(handover["key_facts"])[:1000] or None),
        step("ownership", "Completed", f"{target['name']} is now responsible; an officer is assigned automatically."),
    ])


async def _request(conn, user, case, action, note):
    await conn.execute("insert into public.scope_items (incident_id, description) values (%s, %s)", (case["id"], f"Provide evidence: {note}"[:300]))
    await conn.execute("update public.incidents set status = 'in_progress' where id = %s", (case["id"],))
    await add_event(conn, case["id"], "Official", _with_note("Additional evidence requested.", note), user.id)
    await notify_department(conn, case["department_id"], case["id"], f"Evidence requested on {case['ref']}", note)
    await save_steps(conn, case["id"], [step("evidence", "Pending", f"Official requested more evidence: {note}")])


async def _reject_closure(conn, user, case, action, note):
    await conn.execute("update public.scope_items set status = 'rejected' where incident_id = %s and status = 'proposed'", (case["id"],))
    await conn.execute("insert into public.scope_items (incident_id, description) values (%s, %s)", (case["id"], f"Corrective work: {note}"[:300]))
    await conn.execute("update public.incidents set status = 'in_progress' where id = %s", (case["id"],))
    await add_event(conn, case["id"], "Official", _with_note("Closure rejected.", note), user.id)
    await notify_department(conn, case["department_id"], case["id"], f"Closure of {case['ref']} returned", note)
    await notify_reporters(conn, case["id"], f"{case['ref']}: more work needed",
                           "An official checked the department's evidence and sent the case back for further work.")
    await save_steps(conn, case["id"], [step("approval", "Blocked", f"Closure returned by {user.display_name}: {note}")])


async def _review(conn, user, case, action, note):
    await conn.execute("update public.disputes set status = 'upheld' where incident_id = %s and status in ('open', 'under_review')", (case["id"],))
    await conn.execute("insert into public.scope_items (incident_id, description) values (%s, %s)", (case["id"], f"Corrective work: {note}"[:300]))
    await conn.execute("update public.incidents set status = 'in_progress' where id = %s", (case["id"],))
    await add_event(conn, case["id"], "Official", _with_note("Dispute reviewed. Corrective work required.", note), user.id)
    await notify_reporters(conn, case["id"], f"{case['ref']}: your dispute was accepted",
                           "The department has been asked to carry out corrective work.")
    await save_steps(conn, case["id"], [step("evidence", "Pending", f"Dispute upheld by {user.display_name}; corrective work required.")])


async def _propose(conn, user, case, action, note):
    if not action.verified:
        raise ActionError("Confirm all corrective work is complete.", 422)
    photo_id = phash = image = None
    if action.photo:
        photo_id, image = await store_photo(conn, action.photo, user.id)
        phash = image.phash
    cur = await conn.execute(
        "update public.scope_items set status = 'proposed' where incident_id = %s and status in ('open', 'rejected') returning description",
        (case["id"],))
    proposed = [r["description"] for r in await cur.fetchall()]
    cur = await conn.execute("select description from public.scope_items where incident_id = %s and status = 'proposed' order by created_at", (case["id"],))
    work_items = [r["description"] for r in await cur.fetchall()] or proposed
    exif_gps = image.gps if action.photo else None
    exif_taken = image.taken_at if action.photo else None
    device = (action.latitude, action.longitude) if action.latitude is not None and action.longitude is not None else None
    cur = await conn.execute(
        f"""insert into public.evidence (incident_id, department_id, submitted_by, note, location_text, photo_id, photo_phash,
                                         exif_location, exif_taken_at, device_location, distance_m)
            select %(incident)s, %(department)s, %(user)s, %(note)s, %(location_text)s, %(photo)s, %(phash)s,
                   {_point('e')}, %(taken)s, {_point('d')},
                   round(extensions.st_distance(i.location, coalesce({_point('d')}, {_point('e')})))::int
            from public.incidents i where i.id = %(incident)s
            returning id, distance_m""",
        {"incident": case["id"], "department": case["department_id"], "user": user.id, "note": note,
         "location_text": case["location_text"], "photo": photo_id, "phash": phash, "taken": exif_taken,
         "e_lat": exif_gps[0] if exif_gps else None, "e_lon": exif_gps[1] if exif_gps else None,
         "d_lat": device[0] if device else None, "d_lon": device[1] if device else None})
    saved = await cur.fetchone()
    evidence_id = saved["id"]
    await conn.execute("update public.incidents set status = 'awaiting_approval' where id = %s", (case["id"],))
    await add_event(conn, case["id"], "Department", _with_note("Submitted resolution for human review.", note), user.id)
    await notify_approvers(conn, case["id"], f"{case['ref']} awaiting approval",
                           f"{case['department_name'] or 'The department'} submitted a resolution for review.")
    await notify_reporters(conn, case["id"], f"{case['ref']}: work reported complete",
                           "The department says the work is done. An official will verify it before closing the case.")
    return {"incident_id": case["id"], "ref": case["ref"], "location_text": case["location_text"],
            "work_items": work_items, "note": note, "evidence_id": evidence_id,
            "before_id": case["report_photo_id"], "after_id": photo_id, "after_phash": phash,
            "distance_m": saved["distance_m"], "location_source": "phone GPS" if device else ("photo GPS" if exif_gps else None),
            "taken_at": exif_taken}


async def _approve(conn, user, case, action, note):
    if not action.verified:
        raise ActionError("Confirm you reviewed the evidence, location and remaining work.", 422)
    cur = await conn.execute(
        """select (select count(*) from public.scope_items where incident_id = %s and status in ('open', 'rejected')) as open_items,
                  (select count(*) from public.evidence where incident_id = %s) as evidence""",
        (case["id"], case["id"]))
    check = await cur.fetchone()
    if not case["ownership_confirmed"] or check["evidence"] == 0 or check["open_items"] > 0:
        raise ActionError("Closure is blocked: ownership, evidence and all outstanding work must be complete.", 409)
    await conn.execute("update public.scope_items set status = 'verified' where incident_id = %s and status = 'proposed'", (case["id"],))
    await conn.execute(
        """update public.incidents set status = 'closed', approved_by = %s, approved_at = now(), reopening_requested = false
           where id = %s""", (user.id, case["id"]))
    override = ""
    if case["last_verdict"] in ("partial", "not_verified", "insufficient"):
        override = f" Approved despite the agent's verdict ({case['last_verdict'].replace('_', ' ')}); the official takes responsibility."
    await add_event(conn, case["id"], "Official", _with_note(f"Closure approved by {user.display_name}.{override}", note), user.id)
    await notify_reporters(conn, case["id"], f"{case['ref']} closed",
                           "An official verified the repair and closed your case. If the problem is not fixed, open the case and dispute it.",
                           sms=True)
    await notify_department(conn, case["department_id"], case["id"], f"{case['ref']} closed", f"Closure approved by {user.display_name}.")
    await save_steps(conn, case["id"], [step("approval", "Completed", f"Closure approved by {user.display_name}.{override}")])


async def _recommend(conn, user, case, action, note):
    await conn.execute("update public.incidents set reopening_requested = true where id = %s", (case["id"],))
    await add_event(conn, case["id"], "Official", _with_note("Reopening recommended for official review.", note), user.id)
    await notify_approvers(conn, case["id"], f"Reopening recommended: {case['ref']}", note)


_HANDLERS = {
    "claim": _claim, "accept": _accept, "transfer": _transfer, "request": _request, "propose": _propose,
    "approve": _approve, "reject": _reject_closure, "review": _review, "recommend": _recommend,
}
