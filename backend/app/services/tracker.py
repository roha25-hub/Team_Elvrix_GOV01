"""Live case tracker: where a case is, who holds it, what is done and what is stuck.

Built only from what the agent and staff already record (steps, history, transfers,
work items, evidence, deadline). No AI calls. The citizen sees departments, never
individual officers' names.
"""

import datetime as dt
from typing import Any, Literal

Stage = Literal["reported", "checked", "routed", "accepted", "work", "proof", "closed"]
State = Literal["done", "current", "todo", "problem"]

_LABEL: dict[str, str] = {
    "reported": "Reported",
    "checked": "Checked by the agent",
    "routed": "Sent to the department",
    "accepted": "Department responsible",
    "work": "Work on site",
    "proof": "Repair proof checked",
    "closed": "Official closes it",
}
from app.core.categories import CATEGORIES

_CATEGORY_WORDS = {key: value["label"] for key, value in CATEGORIES.items()}


def _ts(value: Any) -> dt.datetime | None:
    if value is None:
        return None
    if isinstance(value, dt.datetime):
        return value if value.tzinfo else value.replace(tzinfo=dt.timezone.utc)
    return dt.datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def _span(delta: dt.timedelta) -> str:
    minutes = max(0, int(delta.total_seconds() // 60))
    if minutes < 60:
        return f"{minutes} min"
    hours = minutes // 60
    return f"{hours} h" if hours < 48 else f"{hours // 24} days"


def build_tracker(row: dict, now: dt.datetime | None = None) -> dict:
    now = now or dt.datetime.now(dt.timezone.utc)
    status = row["status"]
    steps = row.get("steps") or []
    history = row.get("history") or []
    scope = row.get("scope") or []
    transfers = row.get("transfers") or []
    evidence = row.get("latest_evidence") or {}
    department = row.get("department_name")
    created = _ts(row["created_at"])
    last_change = max([_ts(e["at"]) for e in history] + [created])

    def first_step(name: str) -> dict | None:
        return next((s for s in steps if s["step"] == name), None)

    stages: dict[str, dict] = {k: {"key": k, "label": _LABEL[k], "state": "todo", "detail": None, "at": None}
                               for k in _LABEL}

    # 1. Reported
    intake = first_step("intake")
    how = "Reported with AI Snap" if intake and "AI Snap" in (intake.get("evidence") or "") else "Reported using the form"
    photo = (row.get("photo_check") or {}).get("status")
    photo_note = {"matches": " · photo matches the problem", "unclear": " · photo unclear, an officer will check on site"}.get(photo or "", "")
    stages["reported"].update(state="done", at=created, detail=f"{how}{photo_note}")

    # 2. Checked by the agent
    cls = first_step("classification")
    dup = first_step("duplicate")
    if cls and cls["state"] == "Completed":
        bits = [_CATEGORY_WORDS.get(row["category"], row["category"]), f"{(row.get('severity') or 'medium')} priority"]
        if dup:
            bits.append("no duplicate nearby" if "no similar case" in dup["summary"].lower() else "checked for duplicates nearby")
        stages["checked"].update(state="done", at=_ts(cls["at"]), detail=" · ".join(bits))
    elif cls:
        stages["checked"].update(state="problem", at=_ts(cls["at"]),
                                 detail="The automatic check was unavailable; an officer is reviewing the category and priority.")
    else:
        stages["checked"].update(state="done", at=created, detail=_CATEGORY_WORDS.get(row["category"], row["category"]))

    # 3. Routed
    if department:
        source = " (official directory, read with Olostep)" if row.get("department_origin") == "olostep" else ""
        route = first_step("routing")
        stages["routed"].update(state="done", at=_ts(route["at"]) if route else created, detail=f"{department}{source}")
    else:
        stages["routed"].update(state="current", detail="Waiting for a senior official to choose the department.")

    holder = None
    if not department:
        holder = {"who": "Senior officials", "waiting_for": "to choose the department", "since": last_change}

    # 4. Department accepts
    confirmed = row["ownership_confirmed"]
    if department and confirmed:
        accepted_at = next((_ts(e["at"]) for e in reversed(history)
                            if "accept" in e["message"].lower() or "confirmed as responsible" in e["message"].lower()), None)
        stages["accepted"].update(state="done", at=accepted_at,
                                  detail=f"{department} is responsible (confirmed from the official department directory)")
    elif department and status != "closed":
        stages["accepted"].update(state="current", detail=f"Waiting for {department} to accept the case")
        holder = {"who": department, "waiting_for": "to accept the case", "since": last_change}

    # 5. Work
    work = [{"item": s["d"], "status": {"open": "open", "rejected": "open", "proposed": "submitted",
                                        "verified": "done"}.get(s["s"], "open")} for s in scope]
    done_count = sum(w["status"] != "open" for w in work)
    if status in ("awaiting_approval", "closed") or (work and done_count == len(work)):
        stages["work"].update(state="done", detail=f"All {len(work)} piece(s) of work reported done" if work else "Work reported done")
    elif confirmed:
        label = "Recheck after your dispute" if status == "reopened" else None
        if label:
            stages["work"]["label"] = label
        detail = f"{done_count} of {len(work)} done" if work else "Work in progress"
        stages["work"].update(state="current", detail=detail)
        if holder is None:
            holder = {"who": department or "The department",
                      "waiting_for": "to re-inspect and fix it again" if status == "reopened" else "to complete the work",
                      "since": last_change}

    # 6. Repair proof
    verdict = evidence.get("verdict")
    if evidence.get("submitted_at"):
        at = _ts(evidence["submitted_at"])
        if status == "closed" or verdict == "verified":
            stages["proof"].update(state="done", at=at, detail="The agent checked the repair photo against your report")
        elif verdict in ("partial", "not_verified") and status in ("in_progress", "reopened"):
            stages["proof"].update(state="problem", at=at,
                                   detail="The repair proof did not show everything fixed; it went back to the department")
        elif status == "awaiting_approval":
            stages["proof"].update(state="done", at=at, detail="Repair proof submitted and checked by the agent")
        else:
            stages["proof"].update(state="todo", at=at)

    # 7. Closed
    if status == "closed":
        stages["closed"].update(state="done", at=_ts(row.get("approved_at")),
                                detail=f"Closed by {row.get('approver_name') or 'an authorised official'}")
        holder = None
    elif status == "awaiting_approval":
        stages["closed"].update(state="current", detail="An authorised official is reviewing the repair")
        holder = {"who": "Senior officials", "waiting_for": "to approve the closure", "since": last_change}

    # Problems the citizen should know about
    flags: list[dict] = []
    due = _ts(row.get("due_at"))
    if status != "closed" and due:
        if due < now:
            level = row.get("escalation_level") or 0
            flags.append({"kind": "overdue", "message": f"Overdue by {_span(now - due)}"
                          + (" · senior officials were alerted" if level else "")})
        elif created and (now - created) >= 0.75 * (due - created):
            flags.append({"kind": "sla_risk", "message": f"Most of the response time is used ({_span(due - now)} left)"})
    if len(transfers) >= 2:
        flags.append({"kind": "ping_pong", "message": f"Moved between departments {len(transfers)} times"
                      + (" · senior officials were asked to settle ownership" if first_step("watchdog") else "")})
    if status == "reopened":
        flags.append({"kind": "reopened", "message": "Reopened after your dispute"})
    if stages["proof"]["state"] == "problem":
        flags.append({"kind": "proof_rejected", "message": "Repair proof was not accepted; the department must fix it"})

    order = list(_LABEL)
    current = next((k for k in order if stages[k]["state"] in ("current", "problem")), None)
    return {
        "stages": [stages[k] for k in order],
        "current": current,
        "holder": holder,
        "work": work,
        "transfers": [{"from": t.get("from") or "?", "to": t.get("to") or "?", "at": _ts(t["at"])} for t in transfers],
        "flags": flags,
        "due_at": due if status != "closed" else None,
        "updated_at": last_change,
    }
