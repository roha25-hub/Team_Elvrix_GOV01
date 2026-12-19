"""Writes to the append-only security audit log. Never raises: a failed audit
write is logged but must not break the user's request."""

import logging
from typing import Any, Literal
from uuid import UUID

from psycopg.types.json import Jsonb

AuditKind = Literal["Authorization denied", "Invalid input", "Transition rejected", "Execution failed",
                    "Administrative change", "Account deleted"]
logger = logging.getLogger(__name__)


async def record_audit(
    kind: AuditKind,
    summary: str,
    *,
    actor_id: UUID | None = None,
    incident_id: UUID | None = None,
    client_ip: str | None = None,
    meta: dict[str, Any] | None = None,
) -> None:
    from app.db.pool import get_pool  # local import avoids a circular import

    try:
        async with get_pool().connection() as conn:
            await conn.execute(
                """insert into public.audit_events (kind, summary, actor_id, incident_id, client_ip, meta)
                   values (%s::public.audit_kind, %s, %s, %s, %s::inet, %s)""",
                (kind, summary[:1000], actor_id, incident_id, client_ip, Jsonb(meta) if meta else None),
            )
    except Exception:
        logger.warning("Audit write failed (%s): %s", kind, summary, exc_info=True)
