"""Mirror of frontend/src/types/grievance.ts and operations.ts.

Serialise with `to_json()`: fields that were never set are omitted (Zod `.optional()`
rejects null), while fields explicitly set to None stay as null (Zod `.nullable()`)."""

import datetime as dt
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.core.categories import Category

Stage = Literal["intake", "classification", "duplicate", "routing", "ownership", "evidence", "approval", "watchdog"]
StepState = Literal["Completed", "Pending", "Uncertain", "Failed", "Running", "Blocked"]
Status = Literal["In progress", "Under review", "Awaiting approval", "Closed", "Reopened"]


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    def to_json(self) -> dict:
        return self.model_dump(mode="json", by_alias=True, exclude_unset=True)


class HistoryEvent(CamelModel):
    date: dt.date
    actor: Literal["Citizen", "Agent", "Department", "Official"]
    message: str = Field(min_length=1)


class StepEvent(CamelModel):
    step: Stage
    at: dt.datetime | None = None
    state: StepState
    summary: str = Field(min_length=1)
    tool: str | None = None
    evidence: str | None = None
    retry: str | None = None


class Execution(CamelModel):
    state: StepState
    active_step: Stage | None
    events: list[StepEvent]


class AuditEventOut(CamelModel):
    at: dt.datetime
    kind: Literal["Authorization denied", "Invalid input", "Transition rejected", "Execution failed"]
    summary: str = Field(min_length=1)


class AgentSummary(CamelModel):
    state: Literal["Completed", "Uncertain", "Failed", "Pending"]
    summary: str
    recommendation: str | None = None


class Resolution(CamelModel):
    location: str = Field(min_length=1)
    submitted_at: dt.datetime
    photo: str | None = None


class DisputeOut(CamelModel):
    reason: str = Field(min_length=1)
    photo: str | None = None


class DepartmentSource(CamelModel):
    url: str
    site: str
    read_at: dt.datetime | None = None   # when Olostep last read the official website


class PhotoCheck(CamelModel):
    status: Literal["matches", "mismatch", "unclear"]
    note: str | None = None


class TrackerStage(CamelModel):
    key: Literal["reported", "checked", "routed", "accepted", "work", "proof", "closed"]
    label: str
    state: Literal["done", "current", "todo", "problem"]
    detail: str | None = None
    at: dt.datetime | None = None


class TrackerHolder(CamelModel):
    who: str
    waiting_for: str
    since: dt.datetime


class TrackerWork(CamelModel):
    item: str
    status: Literal["open", "submitted", "done"]


class TrackerTransfer(CamelModel):
    from_: str = Field(alias="from")
    to: str
    at: dt.datetime


class TrackerFlag(CamelModel):
    kind: Literal["overdue", "sla_risk", "ping_pong", "reopened", "proof_rejected"]
    message: str


class Tracker(CamelModel):
    """Live case tracker: built from recorded steps and history, no AI."""
    stages: list[TrackerStage]
    current: str | None = None
    holder: TrackerHolder | None = None
    work: list[TrackerWork]
    transfers: list[TrackerTransfer]
    flags: list[TrackerFlag]
    due_at: dt.datetime | None = None
    updated_at: dt.datetime


class HistoryIntegrity(CamelModel):
    ok: bool               # every history entry matches its SHA-256 chain
    entries: int
    head: str | None = None  # hash of the latest entry (a fingerprint of the whole history)


class Grievance(CamelModel):
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    description: str | None = None
    photo: str | None = None
    dispute: DisputeOut | None = None
    history: list[HistoryEvent] | None = None
    history_integrity: HistoryIntegrity | None = None
    tracker: Tracker | None = None
    priority: Literal["High", "Medium", "Low"] | None = None
    assignee: str | None = None
    reported_at: dt.datetime | None = None
    resolution: Resolution | None = None
    agent: AgentSummary | None = None
    reopening_requested: bool | None = None
    coordinates: tuple[float, float] | None = None
    due_at: dt.datetime | None = None        # response deadline
    overdue: bool | None = None
    escalation: int | None = None           # 0 none, 1 approvers alerted, 2 admins alerted
    contact: str | None = None              # department phone, else the city helpline
    photo_check: "PhotoCheck | None" = None  # does the citizen's photo show the problem?
    department_source: DepartmentSource | None = None  # official page the department was read from (Olostep)
    execution: Execution | None = None
    audit_events: list[AuditEventOut] | None = None
    location: str = Field(min_length=1)
    category: Category
    department: str = Field(min_length=1)
    confirmed: bool
    status: Status
    updated: dt.date
    outstanding: list[str]
    evidence: str | None
    approved_by: str | None
