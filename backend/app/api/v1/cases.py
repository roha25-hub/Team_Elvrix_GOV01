"""Write actions on cases.

POST /reports                   citizen reports an issue (runs the intake agent)
POST /cases/{ref}/dispute       citizen disputes a resolution
POST /cases/{ref}/actions       officer / approver decision
GET  /departments?case={ref}    departments a case can be transferred to
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, status

from app.core.ratelimit import limiter
from app.core.security import CurrentUser, require_citizen, require_role
from app.db.pool import get_pool
from app.services.case_actions import OfficerActionIn, perform
from app.services.citizen_actions import DisputeIn, ReportIn, dispute, submit_report
from app.services.grievances import get_grievance

router = APIRouter()
CaseRef = Annotated[str, Path(pattern=r"^[A-Z]{2,5}-\d{1,9}$", max_length=20)]


@router.post("/reports", status_code=status.HTTP_201_CREATED)
@limiter.limit("10/hour")
async def create_report(request: Request, body: ReportIn, user: CurrentUser = Depends(require_citizen())) -> dict:
    result = await submit_report(user, body)
    case = await get_grievance(result["ref"], "citizen", user)
    if case is None:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Report saved but could not be loaded.")
    return {**case, "linked": result["linked"]}


@router.post("/cases/{ref}/dispute")
@limiter.limit("10/hour")
async def dispute_case(request: Request, ref: CaseRef, body: DisputeIn,
                       user: CurrentUser = Depends(require_citizen())) -> dict:
    await dispute(user, ref, body)
    return await get_grievance(ref, "citizen", user)


@router.post("/cases/{ref}/actions")
@limiter.limit("60/minute")
async def officer_action(request: Request, ref: CaseRef, body: OfficerActionIn,
                         user: CurrentUser = Depends(require_role("officer"))) -> dict:
    if body.id != ref:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Case reference mismatch.")
    await perform(user, ref, body, request.client.host if request.client else None)
    case = await get_grievance(ref, "officer")
    if case is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Case not found.")
    return case


@router.get("/departments")
async def departments(case: str | None = Query(default=None, max_length=20),
                      user: CurrentUser = Depends(require_role("officer"))) -> list[dict]:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select d.name, d.code, j.city from public.departments d
               join public.jurisdictions j on j.id = d.jurisdiction_id
               where %(case)s::text is null
                  or d.jurisdiction_id = (select jurisdiction_id from public.incidents where ref = %(case)s::text)
                  or (select jurisdiction_id from public.incidents where ref = %(case)s::text) is null
               order by j.city, d.name""",
            {"case": case})
        return await cur.fetchall()
