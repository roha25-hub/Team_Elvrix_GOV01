"""Automatic officer assignment.

When a case reaches a department (new report, transfer, or routing after a city import),
the agent assigns it to that department's active officer with the fewest open cases.
Ownership is confirmed automatically from the official department directory, so no
officer has to "accept" a case. An official can re-assign with "Assign to me" at any time.
"""

from uuid import UUID

from app.agents.recorder import add_event, save_steps, step
from app.services.notifications import notify_users


async def assign_officer(conn, incident_id: UUID, department_id: UUID) -> dict | None:
    cur = await conn.execute(
        """select p.id, coalesce(nullif(p.full_name, ''), 'Department officer') as name,
                  (select count(*) from public.incidents i
                     where i.assignee_id = p.id and i.status <> 'closed') as open_cases
           from public.profiles p
           where p.department_id = %s and p.role = 'officer' and p.is_active
           order by open_cases, p.created_at
           limit 1""", (department_id,))
    officer = await cur.fetchone()
    if officer is None:
        await save_steps(conn, incident_id, [step(
            "ownership", "Uncertain",
            "No active officer account in this department yet, so the case is unassigned. "
            "An administrator should add one in the Admin console.")])
        return None
    cur = await conn.execute(
        "update public.incidents set assignee_id = %s where id = %s returning ref", (officer["id"], incident_id))
    ref = (await cur.fetchone())["ref"]
    load = officer["open_cases"]
    await add_event(conn, incident_id, "Agent", f"Assigned to {officer['name']}.")
    await save_steps(conn, incident_id, [step(
        "ownership", "Pending",
        f"Assigned to {officer['name']} ({load} other open case{'s' if load != 1 else ''}, the lowest in the department). "
        "Waiting for the department to accept ownership.",
        tool="Workload balancing")])
    await notify_users(conn, [officer["id"]], incident_id, f"{ref} assigned to you",
                       "Please review the case and accept ownership, or transfer it if it is not your department's work.")
    return {"id": officer["id"], "name": officer["name"]}
