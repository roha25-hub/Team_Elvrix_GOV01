"""In-app notifications ("bell" in the header), plus optional SMS to citizens.

Written inside the same database transaction as the action that caused them, so a
notification exists if and only if the action was saved.

Who gets what:
  reporters(incident)       every citizen who reported the case
  department(dept)          active officers of that department
  approvers()               active approving officials and admins
"""

import asyncio
import logging
from uuid import UUID

from app.core.config import get_settings
from app.services.sms import SmsError, send_text

logger = logging.getLogger(__name__)
_background: set[asyncio.Task] = set()


async def _insert(conn, user_ids, incident_id: UUID | None, title: str, body: str) -> None:
    for user_id in {u for u in user_ids if u is not None}:
        await conn.execute(
            "insert into public.notifications (user_id, incident_id, title, body) values (%s, %s, %s, %s)",
            (user_id, incident_id, title[:120], body[:500]))


async def notify_users(conn, user_ids, incident_id: UUID | None, title: str, body: str) -> None:
    await _insert(conn, user_ids, incident_id, title, body)


async def notify_reporters(conn, incident_id: UUID, title: str, body: str, *, sms: bool = False) -> None:
    cur = await conn.execute(
        """select distinct p.id, p.phone, i.ref from public.reports r
           join public.profiles p on p.id = r.reporter_id
           join public.incidents i on i.id = r.incident_id
           where r.incident_id = %s and p.is_active""", (incident_id,))
    rows = await cur.fetchall()
    await _insert(conn, [r["id"] for r in rows], incident_id, title, body)
    if sms and get_settings().notify_by_sms:
        for row in rows:
            if row["phone"]:
                _send_later(row["phone"], f"CivicResolve {row['ref']}: {title}. {body}"[:300])


async def notify_department(conn, department_id: UUID | None, incident_id: UUID | None, title: str, body: str) -> None:
    if department_id is None:
        return await notify_approvers(conn, incident_id, title, body)
    cur = await conn.execute(
        "select id from public.profiles where department_id = %s and role = 'officer' and is_active", (department_id,))
    await _insert(conn, [r["id"] for r in await cur.fetchall()], incident_id, title, body)


async def notify_approvers(conn, incident_id: UUID | None, title: str, body: str) -> None:
    cur = await conn.execute("select id from public.profiles where role in ('approver', 'admin') and is_active")
    await _insert(conn, [r["id"] for r in await cur.fetchall()], incident_id, title, body)


def _send_later(phone: str, text: str) -> None:
    """SMS is sent after the response, and a failed SMS never fails the action."""
    async def run() -> None:
        try:
            await send_text(phone, text)
        except SmsError:
            logger.warning("Status SMS could not be sent")

    task = asyncio.get_running_loop().create_task(run())
    _background.add(task)
    task.add_done_callback(_background.discard)


# ------------------------------------------------------------------ reading

async def list_for(conn, user_id: UUID, limit: int = 30) -> dict:
    cur = await conn.execute(
        """select n.id, n.title, n.body, n.created_at, n.read_at, i.ref
           from public.notifications n left join public.incidents i on i.id = n.incident_id
           where n.user_id = %s order by n.created_at desc limit %s""", (user_id, limit))
    rows = await cur.fetchall()
    cur = await conn.execute("select count(*) as n from public.notifications where user_id = %s and read_at is null", (user_id,))
    unread = (await cur.fetchone())["n"]
    return {
        "unread": unread,
        "items": [{"id": r["id"], "title": r["title"], "body": r["body"], "caseId": r["ref"],
                   "at": r["created_at"].isoformat(), "read": r["read_at"] is not None} for r in rows],
    }


async def mark_read(conn, user_id: UUID, ids: list[int] | None) -> None:
    if ids:
        await conn.execute("update public.notifications set read_at = now() where user_id = %s and id = any(%s) and read_at is null",
                           (user_id, ids))
    else:
        await conn.execute("update public.notifications set read_at = now() where user_id = %s and read_at is null", (user_id,))
