"""Tamper-evident history check for officials.

GET /integrity   every case history chain + the audit log chain, re-verified now (approver, admin)
"""

from fastapi import APIRouter, Depends

from app.core.security import CurrentUser, require_role
from app.db.pool import get_pool

router = APIRouter()


@router.get("/integrity")
async def integrity(user: CurrentUser = Depends(require_role("approver"))) -> dict:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select i.ref, v.ok, v.entries from public.incidents i
               cross join lateral public.verify_case_chain(i.id) v where v.entries > 0 order by i.ref""")
        cases = await cur.fetchall()
        cur = await conn.execute("select ok, entries from public.verify_audit_chain()")
        audit = await cur.fetchone()
    broken = [c["ref"] for c in cases if not c["ok"]]
    return {
        "cases": {"checked": len(cases), "entries": sum(c["entries"] for c in cases), "broken": broken},
        "audit": {"ok": audit["ok"], "entries": audit["entries"]},
        "ok": not broken and audit["ok"],
    }
