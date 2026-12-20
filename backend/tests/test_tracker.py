import datetime as dt

from app.services.tracker import build_tracker

NOW = dt.datetime(2026, 12, 20, 12, 0, tzinfo=dt.timezone.utc)
T0 = NOW - dt.timedelta(hours=10)


def row(**over) -> dict:
    base = {
        "status": "under_review", "ownership_confirmed": False, "department_name": "Electrical Department",
        "department_origin": "olostep", "category": "light", "severity": "medium", "created_at": T0,
        "due_at": T0 + dt.timedelta(hours=120), "escalation_level": 0, "photo_check": {"status": "matches"},
        "steps": [
            {"step": "intake", "state": "Completed", "summary": "x", "evidence": "Reported with AI Snap · ...", "at": T0.isoformat()},
            {"step": "classification", "state": "Completed", "summary": "x", "at": T0.isoformat()},
            {"step": "duplicate", "state": "Completed", "summary": "No similar case within 300 m.", "at": T0.isoformat()},
            {"step": "routing", "state": "Completed", "summary": "x", "at": T0.isoformat()},
        ],
        "history": [{"at": T0.isoformat(), "actor": "Citizen", "message": "Issue reported."}],
        "scope": [{"d": "Repair the street light", "s": "open"}], "transfers": [], "latest_evidence": None,
    }
    return {**base, **over}


def states(t: dict) -> dict:
    return {s["key"]: s["state"] for s in t["stages"]}


def test_new_case_waits_for_department():
    t = build_tracker(row(), NOW)
    assert states(t)["routed"] == "done" and states(t)["accepted"] == "current" and t["current"] == "accepted"
    assert t["holder"]["who"] == "Electrical Department" and t["holder"]["waiting_for"] == "to accept the case"
    assert t["stages"][0]["detail"].startswith("Reported with AI Snap") and "Olostep" in t["stages"][2]["detail"]
    assert t["flags"] == []


def test_work_in_progress_counts_items():
    t = build_tracker(row(status="in_progress", ownership_confirmed=True,
                          scope=[{"d": "North gate", "s": "verified"}, {"d": "South gate", "s": "open"}]), NOW)
    assert t["current"] == "work" and "1 of 2 done" in t["stages"][4]["detail"]
    assert [w["status"] for w in t["work"]] == ["done", "open"]
    assert t["holder"]["waiting_for"] == "to complete the work"


def test_awaiting_approval_is_held_by_officials():
    t = build_tracker(row(status="awaiting_approval", ownership_confirmed=True,
                          scope=[{"d": "Repair", "s": "proposed"}],
                          latest_evidence={"submitted_at": NOW.isoformat(), "verdict": "verified"}), NOW)
    assert t["current"] == "closed" and t["holder"]["who"] == "Senior officials"
    assert states(t)["proof"] == "done" and states(t)["work"] == "done"


def test_closed_case_has_no_holder_or_deadline():
    t = build_tracker(row(status="closed", ownership_confirmed=True, approver_name="Approving Official",
                          approved_at=NOW, scope=[{"d": "Repair", "s": "verified"}],
                          latest_evidence={"submitted_at": NOW.isoformat(), "verdict": "verified"}), NOW)
    assert all(s["state"] == "done" for s in t["stages"]) and t["holder"] is None and t["due_at"] is None


def test_flags_overdue_ping_pong_and_rejected_proof():
    t = build_tracker(row(status="in_progress", ownership_confirmed=True, due_at=NOW - dt.timedelta(hours=30),
                          escalation_level=1,
                          transfers=[{"from": "A", "to": "B", "at": T0.isoformat()}, {"from": "B", "to": "A", "at": T0.isoformat()}],
                          latest_evidence={"submitted_at": T0.isoformat(), "verdict": "not_verified"}), NOW)
    kinds = [f["kind"] for f in t["flags"]]
    assert kinds == ["overdue", "ping_pong", "proof_rejected"]
    assert "senior officials were alerted" in t["flags"][0]["message"]


def test_risk_flag_at_75_percent():
    t = build_tracker(row(created_at=NOW - dt.timedelta(hours=90), due_at=NOW + dt.timedelta(hours=30)), NOW)
    assert [f["kind"] for f in t["flags"]] == ["sla_risk"]
