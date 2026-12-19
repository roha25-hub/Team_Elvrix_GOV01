"""Response deadlines (SLA) and automatic escalation.

Every case gets a deadline when it is reported: the department's own SLA if it has one,
otherwise by priority (high 2 days, medium 5 days, low 10 days). A dispute restarts it.

A background check (every SLA_CHECK_MINUTES) escalates late cases:
  level 1 - deadline passed          -> department, approving officials and the citizen are told
  level 2 - twice the allowed time   -> admins are told as well
Escalation never changes who owns the case; it makes the delay visible to the people
who can act on it, and it is recorded in the case history.
"""

import asyncio
import logging

from app.agents.recorder import add_event
from app.core.config import get_settings
from app.db.pool import DatabaseUnavailable, get_pool
from app.services.notifications import notify_department, notify_reporters, notify_users

logger = logging.getLogger(__name__)
_LOCK_ID = 7_310_001  # Postgres advisory lock: only one server instance escalates at a time

_DUE_SQL = """
select i.id, i.ref, i.title, i.department_id, i.due_at, i.created_at, i.escalation_level, i.status::text as status,
       d.name as department_name
from public.incidents i left join public.departments d on d.id = i.department_id
where i.status <> 'closed' and i.due_at is not null and (
        (i.escalation_level = 0 and i.due_at < now())
     or (i.escalation_level = 1 and i.due_at + greatest(i.due_at - i.created_at, interval '1 day') < now()))
order by i.due_at
limit 100
for update of i skip locked
"""


async def escalate_overdue() -> int:
    count = 0
    async with get_pool().connection() as conn:
        async with conn.transaction():
            cur = await conn.execute("select pg_try_advisory_xact_lock(%s) as ok", (_LOCK_ID,))
            if not (await cur.fetchone())["ok"]:
                return 0
            cur = await conn.execute(_DUE_SQL)
            for case in await cur.fetchall():
                level = case["escalation_level"] + 1
                owner = case["department_name"] or "no department yet"
                due = case["due_at"].strftime("%d %b %Y")
                await conn.execute(
                    "update public.incidents set escalation_level = %s, escalated_at = now() where id = %s", (level, case["id"]))
                if level == 1:
                    await add_event(conn, case["id"], "Agent",
                                    f"Response deadline ({due}) passed while the case was with {owner}. "
                                    "Escalated to approving officials.")
                    await notify_department(conn, case["department_id"], case["id"], f"{case['ref']} is overdue",
                                            f"The response deadline was {due}. Please update the case.")
                    await _notify_role(conn, ("approver", "admin"), case["id"], f"Overdue: {case['ref']}",
                                       f"{case['title'][:80]} - with {owner}, due {due}.")
                    await notify_reporters(conn, case["id"], f"{case['ref']} is delayed",
                                           "The department missed its response deadline. Senior officials have been alerted.")
                else:
                    await add_event(conn, case["id"], "Agent",
                                    f"Still unresolved at twice the allowed time (due {due}). Escalated to administrators.")
                    await _notify_role(conn, ("admin",), case["id"], f"Seriously overdue: {case['ref']}",
                                       f"{case['title'][:80]} - with {owner}, due {due}.")
                count += 1
    if count:
        logger.info("Escalated %s overdue case(s)", count)
    return count


async def _notify_role(conn, roles: tuple[str, ...], incident_id, title: str, body: str) -> None:
    cur = await conn.execute("select id from public.profiles where role::text = any(%s) and is_active", (list(roles),))
    await notify_users(conn, [r["id"] for r in await cur.fetchall()], incident_id, title, body)


async def run_forever() -> None:
    interval = max(1, get_settings().sla_check_minutes) * 60
    while True:
        try:
            await escalate_overdue()
        except DatabaseUnavailable:
            pass
        except Exception:
            logger.exception("Deadline check failed")
        await asyncio.sleep(interval)
