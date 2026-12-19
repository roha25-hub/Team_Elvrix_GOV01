"""The output must match the frontend's Zod schema exactly:
optional fields are absent (not null); nullable fields are present as null."""

import datetime as dt
import uuid

from app.services.case_actions import allowed_actions
from app.services.grievances import APPROVAL_TASK, OWNERSHIP_TASK, outstanding_work, to_grievance

NOW = dt.datetime(2026, 12, 19, 10, 30, tzinfo=dt.timezone.utc)


def base_row(**overrides):
    row = {
        "id": uuid.uuid4(), "ref": "CR-1001", "title": "Water logging at school gate", "summary": None,
        "category": "water", "severity": "high", "status": "in_progress", "ownership_confirmed": True,
        "location_text": "North gate, Govt School, Nagpur", "agent_recommendation": None, "reopening_requested": False,
        "created_at": NOW, "updated_at": NOW, "assignee_id": None, "approved_by": None, "department_id": None,
        "lat": 21.1458, "lon": 79.0882, "department_name": "Drainage", "assignee_name": "Assigned officer",
        "approver_name": "Authorised official", "description": "Water near the gate [phone removed]",
        "report_photo_id": None,
        "scope": [{"d": "Clear drain at north gate", "s": "verified"}, {"d": "Pump water at south gate", "s": "open"}],
        "latest_evidence": None, "open_dispute": None,
        "history": [{"at": "2026-12-19T10:30:00+00:00", "actor": "Citizen", "message": "Reported"}],
        "steps": [], "audit": [],
    }
    row.update(overrides)
    return row


def test_two_gates_only_the_unfixed_gate_is_outstanding():
    assert outstanding_work(base_row()) == ["Pump water at south gate"]


def test_outstanding_rules():
    assert outstanding_work(base_row(ownership_confirmed=False))[0] == OWNERSHIP_TASK
    awaiting = base_row(status="awaiting_approval", scope=[{"d": "Fix", "s": "proposed"}])
    assert outstanding_work(awaiting) == [APPROVAL_TASK]
    assert outstanding_work(base_row(status="closed")) == []


def test_citizen_view_hides_staff_fields():
    data = to_grievance(base_row(), "citizen").to_json()
    assert data["id"] == "CR-1001"
    assert data["status"] == "In progress"
    assert data["priority"] == "High"
    assert data["evidence"] is None and data["approvedBy"] is None  # nullable -> present as null
    assert data["coordinates"] == [21.1458, 79.0882]
    assert data["history"][0]["date"] == "2026-12-19"
    for hidden in ("assignee", "execution", "auditEvents", "agent", "reopeningRequested"):
        assert hidden not in data


def test_officer_view_includes_execution_and_null_assignee():
    steps = [
        {"step": "intake", "at": "2026-12-19T10:30:00+00:00", "state": "Completed", "summary": "Saved", "tool": None},
        {"step": "routing", "at": "2026-12-19T10:31:00+00:00", "state": "Uncertain", "summary": "Two departments match"},
    ]
    data = to_grievance(base_row(steps=steps), "officer").to_json()
    assert data["assignee"] is None  # explicit null = pending assignment
    assert data["execution"]["state"] == "Uncertain"
    assert data["execution"]["activeStep"] == "routing"
    assert "tool" not in data["execution"]["events"][0]
    assert data["agent"] == {"state": "Uncertain", "summary": "Two departments match"}


def test_photos_are_attached_as_data_urls():
    photo_id = uuid.uuid4()
    url = "data:image/jpeg;base64,AAAA"
    data = to_grievance(base_row(report_photo_id=str(photo_id)), "citizen", {photo_id: url}).to_json()
    assert data["photo"] == url


def test_allowed_actions_match_frontend_rules():
    case = {"status": "under_review", "reopening_requested": False, "assignee_id": None, "ownership_confirmed": False}
    assert allowed_actions(case) == {"claim", "accept", "transfer"}
    case.update(status="awaiting_approval", ownership_confirmed=True, assignee_id=uuid.uuid4())
    assert allowed_actions(case) == {"approve", "reject", "request", "transfer"}
    case.update(status="closed")
    assert allowed_actions(case) == {"recommend"}
    case.update(reopening_requested=True)
    assert allowed_actions(case) == set()
