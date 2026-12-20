"""Turns database rows into the frontend's Grievance shape.

Citizen view: only their own cases, no staff internals.
Officer view: plus assignment, agent execution, recommendation and audit events."""

import datetime as dt
from typing import Any, Literal
from uuid import UUID

from app.core.security import CurrentUser
from app.db.pool import get_pool
from app.repositories import grievances as repo
from app.services.tracker import build_tracker
from app.schemas.grievance import Grievance
from app.services.media import load_photos

Workspace = Literal["citizen", "officer"]

APPROVAL_TASK = "Review evidence and approve or return the case"
OWNERSHIP_TASK = "Confirm departmental ownership"

STATUS_LABEL = {
    "new": "Under review",
    "in_progress": "In progress",
    "under_review": "Under review",
    "awaiting_approval": "Awaiting approval",
    "closed": "Closed",
    "reopened": "Reopened",
}
PRIORITY_LABEL = {"high": "High", "medium": "Medium", "low": "Low"}
# The case-level agent badge only has four states.
AGENT_STATE = {"Completed": "Completed", "Uncertain": "Uncertain", "Failed": "Failed",
               "Pending": "Pending", "Running": "Pending", "Blocked": "Pending"}


def _parse_ts(value: Any) -> dt.datetime:
    return value if isinstance(value, dt.datetime) else dt.datetime.fromisoformat(value)


def outstanding_work(row: dict) -> list[str]:
    status = row["status"]
    if status == "closed":
        return []
    items: list[str] = []
    if not row["ownership_confirmed"]:
        items.append(OWNERSHIP_TASK)
    for item in row.get("scope") or []:
        if item["s"] in ("open", "rejected"):
            items.append(item["d"])
    if status == "awaiting_approval":
        items.append(APPROVAL_TASK)
    return items


def _uuid(value: Any) -> UUID | None:
    if value is None:
        return None
    return value if isinstance(value, UUID) else UUID(str(value))


def photo_ids(row: dict) -> set[UUID]:
    ids = {_uuid(row.get("report_photo_id"))}
    ids.add(_uuid((row.get("latest_evidence") or {}).get("photo_id")))
    ids.add(_uuid((row.get("open_dispute") or {}).get("photo_id")))
    return {i for i in ids if i is not None}


def to_grievance(row: dict, workspace: Workspace, photos: dict[UUID, str] | None = None) -> Grievance:
    photos = photos or {}
    evidence = row.get("latest_evidence")
    dispute = row.get("open_dispute")

    data: dict[str, Any] = {
        "id": row["ref"],
        "title": row["title"],
        "location": row["location_text"],
        "category": row["category"],
        "department": row.get("department_name") or "Unassigned",
        "confirmed": row["ownership_confirmed"],
        "status": STATUS_LABEL[row["status"]],
        "updated": _parse_ts(row["updated_at"]).date(),
        "outstanding": outstanding_work(row),
        "evidence": (evidence.get("summary") or "Evidence submitted; verification pending.") if evidence else None,
        "approved_by": row["approver_name"] if row.get("approved_by") else None,
        "reported_at": row["created_at"],
    }
    if row.get("description"):
        data["description"] = row["description"]
    if row.get("severity"):
        data["priority"] = PRIORITY_LABEL[row["severity"]]
    if row.get("due_at") and row["status"] != "closed":
        due = _parse_ts(row["due_at"])
        data["due_at"] = due
        data["overdue"] = due < dt.datetime.now(dt.timezone.utc)
        data["escalation"] = row.get("escalation_level") or 0
    if row.get("contact_phone"):
        data["contact"] = row["contact_phone"]
    if row.get("department_origin") == "olostep" and row.get("department_source"):
        from urllib.parse import urlsplit
        data["department_source"] = {"url": row["department_source"],
                                     "site": (urlsplit(row["department_source"]).hostname or "").removeprefix("www."),
                                     "read_at": row.get("directory_read_at")}
    if row.get("lat") is not None and row.get("lon") is not None:
        data["coordinates"] = (row["lat"], row["lon"])
    report_photo = photos.get(_uuid(row.get("report_photo_id")))
    if report_photo:
        data["photo"] = report_photo
        check = row.get("photo_check") or {}
        if check.get("status"):
            data["photo_check"] = {"status": check["status"], "note": check.get("note")}
    if row.get("history"):
        data["history"] = [
            {"date": _parse_ts(e["at"]).date(), "actor": e["actor"], "message": e["message"]} for e in row["history"]
        ]
    data["tracker"] = build_tracker(row)
    if row.get("chain") and row["chain"].get("entries"):
        data["history_integrity"] = row["chain"]
    if evidence and evidence.get("submitted_at"):
        resolution: dict[str, Any] = {
            "location": evidence.get("location_text") or row["location_text"],
            "submitted_at": evidence["submitted_at"],
        }
        if photos.get(_uuid(evidence.get("photo_id"))):
            resolution["photo"] = photos[_uuid(evidence["photo_id"])]
        data["resolution"] = resolution
    if dispute:
        data["dispute"] = {"reason": dispute["reason"]}
        if photos.get(_uuid(dispute.get("photo_id"))):
            data["dispute"]["photo"] = photos[_uuid(dispute["photo_id"])]

    if workspace == "officer":
        data["assignee"] = row["assignee_name"] if row.get("assignee_id") else None
        data["reopening_requested"] = bool(row.get("reopening_requested"))
        steps = row.get("steps") or []
        if steps:
            last = steps[-1]
            data["execution"] = {
                "state": last["state"],
                "active_step": None if last["state"] == "Completed" else last["step"],
                "events": [{k: v for k, v in s.items() if v is not None} for s in steps],
            }
            agent: dict[str, Any] = {"state": AGENT_STATE[last["state"]], "summary": last["summary"]}
            if row.get("agent_recommendation"):
                agent["recommendation"] = row["agent_recommendation"]
            data["agent"] = agent
        if row.get("audit"):
            data["audit_events"] = row["audit"]

    return Grievance.model_validate(data)


def scope_for(user: CurrentUser, workspace: Workspace) -> dict:
    """Which cases may this user see in this workspace?"""
    if workspace == "citizen":
        return {"reporter_id": user.id}
    if user.role == "officer":
        return {"department_id": user.department_id}
    return {}


async def list_grievances(user: CurrentUser, workspace: Workspace) -> list[dict]:
    async with get_pool().connection() as conn:
        rows = await repo.fetch(conn, include_audit=workspace == "officer", **scope_for(user, workspace))
        ids = set().union(*(photo_ids(r) for r in rows)) if rows else set()
        photos = await load_photos(conn, ids)
    return [to_grievance(r, workspace, photos).to_json() for r in rows]


async def get_grievance(ref: str, workspace: Workspace, user: CurrentUser | None = None) -> dict | None:
    scope = scope_for(user, workspace) if user else {}
    async with get_pool().connection() as conn:
        rows = await repo.fetch(conn, ref=ref, include_audit=workspace == "officer", limit=1, **scope)
        if not rows:
            return None
        photos = await load_photos(conn, photo_ids(rows[0]))
    return to_grievance(rows[0], workspace, photos).to_json()
