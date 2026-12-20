"""Writes agent steps (Command Center) and case events (citizen timeline).
Both tables are append-only in the database."""

from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

Stage = Literal["intake", "classification", "duplicate", "routing", "ownership", "evidence", "approval", "watchdog"]
StepState = Literal["Completed", "Pending", "Uncertain", "Failed", "Running", "Blocked"]
Actor = Literal["Citizen", "Agent", "Department", "Official"]


def step(stage: Stage, state: StepState, summary: str, *, tool: str | None = None,
         evidence: str | None = None, retry: str | None = None) -> dict:
    """A step captured in memory with its timestamp; saved later with save_steps()."""
    return {"step": stage, "state": state, "summary": summary[:1000], "tool": tool,
            "evidence": (evidence or None) and evidence[:1000], "retry": retry, "at": datetime.now(timezone.utc)}


async def save_steps(conn, incident_id: UUID, steps: list[dict]) -> None:
    for s in steps:
        await conn.execute(
            """insert into public.agent_steps (incident_id, run_id, step, state, summary, tool, evidence, retry, at)
               values (%s, %s, %s::public.agent_stage, %s::public.step_state, %s, %s, %s, %s, %s)""",
            (incident_id, incident_id, s["step"], s["state"], s["summary"], s["tool"], s["evidence"], s["retry"], s["at"]),
        )


async def add_event(conn, incident_id: UUID, actor: Actor, message: str, actor_id: UUID | None = None) -> None:
    await conn.execute(
        "insert into public.case_events (incident_id, actor, actor_id, message) values (%s, %s::public.event_actor, %s, %s)",
        (incident_id, actor, actor_id, message[:1000]),
    )
