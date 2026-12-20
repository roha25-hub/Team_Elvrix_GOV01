"""Watchdog agent: watches every open case so nothing quietly stalls.

One cycle (hourly, or on demand from the Command Center):

    scan open cases --> rules (plain code, free)
        sla_risk   75%+ of the response time used, work still open
        overdue    deadline passed
        ping_pong  passed between departments 2+ times
    --> for NEW problems only (same case + problem is not re-flagged for 24 h):
        Olostep    official notices for the city today (rain alerts, road works...)
                   once per city per day, cached, only when something was flagged
        Gemini     short escalation brief for the senior official; for ping-pong it
                   names the department that should own it, from the official
                   directory (Olostep-imported), with a reason ("ownership court")
        record     finding + agent step + case history + notifications

The agent only recommends. It never transfers, closes or reassigns a case.
"""

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone
from uuid import UUID

from pydantic import BaseModel

from app.agents.recorder import add_event, save_steps, step
from app.core.config import get_settings
from app.db.pool import DatabaseUnavailable, get_pool
from app.services.llm import LLMUnavailable, get_gateway
from app.services.notifications import notify_approvers, notify_department
from app.services.olostep import OlostepError, get_olostep
from app.services.olostep.client import credit_meter

logger = logging.getLogger(__name__)
_LOCK_ID = 7_310_002
RISK_SHARE = 0.75
PING_PONG_TRANSFERS = 2
REFLAG_AFTER = timedelta(hours=24)
MAX_BRIEFS_PER_RUN = 8
OLOSTEP_TIMEOUT_S = 60
IST = timezone(timedelta(hours=5, minutes=30))


class AlreadyRunning(Exception):
    pass


class WatchdogBrief(BaseModel):
    headline: str
    situation: str
    blockers_considered: str
    recommended_action: str
    recommended_department_code: str
    urgency: str


BRIEF_PROMPT = """You are the CivicResolve watchdog. Write a short escalation brief for the senior
official (nodal officer) about one stalled civic grievance. Use only the facts given.
- headline: max 12 words
- situation: 1-2 sentences: what is stuck and for how long
- blockers_considered: 1 sentence on whether the official notices given explain the delay
  (e.g. a heavy-rain alert); say "No official notice explains the delay" if none does
- recommended_action: 1-2 concrete sentences (who should do what, by when)
- recommended_department_code: for department ping-pong, the code of the department that
  should own this case according to the department list and what each handles; otherwise
  the current department's code; "NONE" if unclear
- urgency: high | medium | low
You only advise. A human official decides."""

_SCAN_SQL = """
select i.id, i.ref, i.title, coalesce(i.summary, '') as summary, i.status::text as status,
       i.severity::text as severity, i.category::text as category, i.created_at, i.due_at,
       i.department_id, d.name as department, d.code as department_code,
       i.jurisdiction_id, j.city, j.state,
       (select count(*) from public.ownership_transfers t where t.incident_id = i.id)::int as transfers,
       (select string_agg(coalesce(fd.name, '?') || ' -> ' || coalesce(td.name, '?') || ': ' || coalesce(t.reason, ''),
                          '; ' order by t.transferred_at)
          from public.ownership_transfers t
          left join public.departments fd on fd.id = t.from_department_id
          left join public.departments td on td.id = t.to_department_id
         where t.incident_id = i.id) as trail,
       (select string_agg(s.description || ' [' || s.status::text || ']', '; ' order by s.created_at)
          from public.scope_items s where s.incident_id = i.id) as work,
       array(select f.kind from public.watchdog_findings f
              where f.incident_id = i.id and f.created_at > now() - %(reflag)s::interval) as recent
from public.incidents i
left join public.departments d on d.id = i.department_id
left join public.jurisdictions j on j.id = i.jurisdiction_id
where i.status <> 'closed'
order by i.due_at nulls last
"""


def assess(case: dict, now: datetime) -> list[tuple[str, str]]:
    """The rules. Returns [(kind, detail)] for this case. Plain code, no AI."""
    found: list[tuple[str, str]] = []
    if case["due_at"]:
        total = (case["due_at"] - case["created_at"]).total_seconds()
        used = (now - case["created_at"]).total_seconds()
        due = case["due_at"].astimezone(IST).strftime("%d %b, %I:%M %p")
        if now >= case["due_at"]:
            late = now - case["due_at"]
            found.append(("overdue", f"Deadline passed {_span(late)} ago (was due {due}); work still open."))
        elif total > 0 and used / total >= RISK_SHARE:
            found.append(("sla_risk", f"{round(100 * used / total)}% of the response time used; due {due} "
                                      f"({_span(case['due_at'] - now)} left) and work is still open."))
    if case["transfers"] >= PING_PONG_TRANSFERS:
        found.append(("ping_pong", f"Passed between departments {case['transfers']} times: {case['trail'] or 'no reasons recorded'}"[:500]))
    return found


def _span(delta: timedelta) -> str:
    hours = int(delta.total_seconds() // 3600)
    return f"{hours // 24} day(s) {hours % 24} h" if hours >= 24 else f"{max(hours, 0)} h {int(delta.total_seconds() // 60) % 60} min"


async def _city_notices(city: str, state: str | None, today: str) -> dict:
    """Official notices that could explain delays (cached per city per day by the date in the task)."""
    where = f"{city}, {state}" if state else city
    try:
        data = await asyncio.wait_for(get_olostep().answer(
            f"As of {today}, list official public notices for {where}, India that could delay municipal repair "
            "work today: IMD weather warnings or heavy-rain alerts, municipal road-work, water-shutdown or tender "
            "notices, declared emergencies. Only official government sources. Return an empty list if none.",
            json_format={"notices": [{"type": "", "summary": "", "source_url": ""}]}), OLOSTEP_TIMEOUT_S)
        found = json.loads((data.get("result") or {}).get("json_content") or "{}")
        notices = [{"type": str(n.get("type", ""))[:40], "summary": str(n.get("summary", ""))[:240],
                    "source": str(n.get("source_url", ""))[:300]}
                   for n in (found.get("notices") or []) if isinstance(n, dict) and n.get("summary")][:5]
        return {"checked": True, "notices": notices}
    except (OlostepError, ValueError, asyncio.TimeoutError) as exc:
        logger.info("Watchdog notice check failed for %s: %s", city, type(exc).__name__)
        return {"checked": False, "notices": []}


async def _brief(case: dict, kind: str, detail: str, notices: dict, departments: list[dict]) -> WatchdogBrief | None:
    dept_list = "\n".join(f"{d['code']}: {d['name']} (handles: {', '.join(d['categories']) or 'unspecified'})"
                          for d in departments) or "(no department list)"
    notes = "; ".join(f"{n['type']}: {n['summary']}" for n in notices["notices"]) or \
        ("none found" if notices["checked"] else "could not be checked")
    task = (f"Problem found: {kind} - {detail}\nCurrent department: {case['department'] or 'none'} "
            f"({case['department_code'] or 'NONE'})\nPriority: {case['severity']}\nDepartments:\n{dept_list}")
    untrusted = (f"Case {case['ref']}: {case['title']}\nSummary: {case['summary']}\nOpen work: {case['work'] or 'none'}\n"
                 f"Transfers: {case['trail'] or 'none'}\nOfficial notices today: {notes}")
    try:
        return await get_gateway().generate_json(purpose="watchdog", system=BRIEF_PROMPT, task=task,
                                                 untrusted=untrusted, schema=WatchdogBrief, incident_id=case["id"])
    except LLMUnavailable as exc:
        logger.info("Watchdog brief unavailable for %s: %s", case["ref"], exc)
        return None


_STEP_STATE = {"sla_risk": "Uncertain", "overdue": "Blocked", "ping_pong": "Blocked"}
_TITLE = {"sla_risk": "Deadline at risk", "overdue": "Overdue", "ping_pong": "Department ping-pong"}


async def run_cycle(trigger: str, user_id: UUID | None = None) -> dict:
    """One watchdog cycle. Raises AlreadyRunning if another cycle holds the lock."""
    pool = get_pool()
    now = datetime.now(timezone.utc)
    async with pool.connection() as lock:
        cur = await lock.execute("select pg_try_advisory_lock(%s) as ok", (_LOCK_ID,))
        if not (await cur.fetchone())["ok"]:
            raise AlreadyRunning()
        try:
            return await _run(trigger, user_id, now)
        finally:
            await lock.execute("select pg_advisory_unlock(%s)", (_LOCK_ID,))


async def _run(trigger: str, user_id: UUID | None, now: datetime) -> dict:
    meter: list[int] = []
    token = credit_meter.set(meter)
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            "insert into public.watchdog_runs (trigger, triggered_by) values (%s, %s) returning id", (trigger, user_id))
        run_id = (await cur.fetchone())["id"]
        cur = await conn.execute(_SCAN_SQL, {"reflag": f"{int(REFLAG_AFTER.total_seconds())} seconds"})
        cases = await cur.fetchall()

    new: list[tuple[dict, str, str]] = []
    for case in cases:
        for kind, detail in assess(case, now):
            if kind not in case["recent"]:
                new.append((case, kind, detail))

    contexts: dict[str, dict] = {}
    today = now.astimezone(IST).strftime("%d %B %Y")
    briefs = 0
    try:
        for case, kind, detail in new:
            city_key = case["city"] or ""
            if city_key and city_key not in contexts:
                contexts[city_key] = await _city_notices(case["city"], case["state"], today)
            notices = contexts.get(city_key, {"checked": False, "notices": []})
            departments: list[dict] = []
            brief = None
            if briefs < MAX_BRIEFS_PER_RUN:
                async with get_pool().connection() as conn:
                    if case["jurisdiction_id"]:
                        cur = await conn.execute(
                            """select id, code, name, categories::text[] as categories from public.departments
                               where jurisdiction_id = %s and active order by name""", (case["jurisdiction_id"],))
                        departments = await cur.fetchall()
                brief = await _brief(case, kind, detail, notices, departments)
                briefs += brief is not None
            await _record(run_id, case, kind, detail, brief, notices, departments)
    finally:
        credit_meter.reset(token)

    flagged_cases = len({c["id"] for c, _, _ in new})
    async with get_pool().connection() as conn:
        await conn.execute(
            """update public.watchdog_runs set finished_at = now(), scanned = %s, flagged = %s, briefs = %s,
                      credits = %s, context = %s::jsonb where id = %s""",
            (len(cases), flagged_cases, briefs, sum(meter), json.dumps(contexts), run_id))
    logger.info("Watchdog cycle (%s): scanned %s, new problems %s, briefs %s", trigger, len(cases), len(new), briefs)
    return {"runId": str(run_id), "scanned": len(cases), "newFindings": len(new), "briefs": briefs,
            "credits": sum(meter), "citiesChecked": list(contexts)}


async def _record(run_id, case: dict, kind: str, detail: str, brief: WatchdogBrief | None,
                  notices: dict, departments: list[dict]) -> None:
    recommended = None
    payload = None
    if brief:
        code = brief.recommended_department_code.strip().upper()
        recommended = next((d for d in departments if d["code"].upper() == code), None)
        payload = {"headline": brief.headline.strip()[:120], "situation": brief.situation.strip()[:400],
                   "blockers": brief.blockers_considered.strip()[:300], "action": brief.recommended_action.strip()[:400],
                   "urgency": brief.urgency.strip().lower() if brief.urgency.strip().lower() in ("high", "medium", "low") else "medium",
                   "notices": notices["notices"], "noticesChecked": notices["checked"]}
    summary = f"{_TITLE[kind]}: {detail}"
    if payload:
        summary += f" Recommended: {payload['action']}"
    if kind == "ping_pong" and recommended:
        summary += f" Suggested owner: {recommended['name']} (official directory)."
    async with get_pool().connection() as conn, conn.transaction():
        await conn.execute(
            """insert into public.watchdog_findings (run_id, incident_id, kind, detail, brief, recommended_department_id)
               values (%s, %s, %s, %s, %s::jsonb, %s)""",
            (run_id, case["id"], kind, detail[:500], json.dumps(payload) if payload else None,
             recommended["id"] if recommended else None))
        await save_steps(conn, case["id"], [step(
            "watchdog", _STEP_STATE[kind], summary, tool="Watchdog · rules + Gemini + Olostep notices",
            evidence=("Official notices: " + ("; ".join(n["summary"] for n in notices["notices"]) or "none found"))
            if notices["checked"] else "Official notices could not be checked")])
        if kind == "ping_pong":
            owner = f" The agent suggests {recommended['name']} should own it." if recommended else ""
            await add_event(conn, case["id"], "Agent",
                            f"Watchdog: this case has moved between departments {case['transfers']} times. "
                            f"Senior officials were asked to settle ownership.{owner}")
            await notify_approvers(conn, case["id"], f"Ping-pong: {case['ref']}",
                                   (payload["headline"] if payload else detail)[:200])
        elif kind == "sla_risk":
            await add_event(conn, case["id"], "Agent",
                            "Watchdog: most of the response time is used and work is still open. "
                            "The department and senior officials were alerted.")
            await notify_department(conn, case["department_id"], case["id"], f"Deadline at risk: {case['ref']}", detail[:200])
            await notify_approvers(conn, case["id"], f"Deadline at risk: {case['ref']}",
                                   (payload["headline"] if payload else detail)[:200])
        else:  # overdue: the deadline checker already notified people; add the brief for officials
            await notify_approvers(conn, case["id"], f"Escalation brief: {case['ref']}",
                                   (payload["headline"] if payload else detail)[:200])


async def overview(limit_runs: int = 5) -> dict:
    """Recent cycles + problems flagged in the last 24 h (latest per case and kind)."""
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select r.id, r.started_at, r.finished_at, r.trigger, r.scanned, r.flagged, r.briefs, r.credits,
                      p.full_name as triggered_by
               from public.watchdog_runs r left join public.profiles p on p.id = r.triggered_by
               order by r.started_at desc limit %s""", (limit_runs,))
        runs = await cur.fetchall()
        cur = await conn.execute(
            """select distinct on (f.incident_id, f.kind) f.id, f.kind, f.detail, f.brief, f.created_at,
                      i.ref, i.title, i.status::text as status, d.name as department, rd.name as recommended,
                      rd.source_url as recommended_source
               from public.watchdog_findings f
               join public.incidents i on i.id = f.incident_id
               left join public.departments d on d.id = i.department_id
               left join public.departments rd on rd.id = f.recommended_department_id
               where f.created_at > now() - interval '24 hours' and i.status <> 'closed'
               order by f.incident_id, f.kind, f.created_at desc""")
        findings = await cur.fetchall()
    order = {"ping_pong": 0, "overdue": 1, "sla_risk": 2}
    findings.sort(key=lambda f: (order[f["kind"]], f["ref"]))
    return {
        "everyMinutes": get_settings().watchdog_minutes,
        "runs": [{"id": str(r["id"]), "startedAt": r["started_at"].isoformat(),
                  "finishedAt": r["finished_at"].isoformat() if r["finished_at"] else None,
                  "trigger": r["trigger"], "by": r["triggered_by"], "scanned": r["scanned"], "flagged": r["flagged"],
                  "briefs": r["briefs"], "credits": r["credits"]} for r in runs],
        "findings": [{"id": f["id"], "kind": f["kind"], "detail": f["detail"], "brief": f["brief"],
                      "at": f["created_at"].isoformat(), "ref": f["ref"], "title": f["title"], "status": f["status"],
                      "department": f["department"], "recommended": f["recommended"],
                      "recommendedSource": f["recommended_source"]} for f in findings],
    }


async def run_forever() -> None:
    interval = max(5, get_settings().watchdog_minutes) * 60
    await asyncio.sleep(60)  # let the server finish starting
    while True:
        try:
            await run_cycle("scheduled")
        except (AlreadyRunning, DatabaseUnavailable):
            pass
        except Exception:
            logger.exception("Watchdog cycle failed")
        await asyncio.sleep(interval)
