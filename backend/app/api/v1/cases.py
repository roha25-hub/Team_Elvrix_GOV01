"""Write actions on cases.

POST /reports                   citizen reports an issue (runs the intake agent)
POST /reports/snap              AI Snap: photo only -> draft report (nothing saved)
POST /reports/photo-check       report form: photo authenticity gate (nothing saved)
POST /cases/{ref}/resolve-snap  officer: one repair photo -> agent writes and submits the resolution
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
from app.agents.resolve_snap import resolve_with_photo
from app.agents.snap import SnapRejected, analyse, check_only
from app.services.audit import record_audit
from app.services.citizen_actions import DisputeIn, ReportIn, dispute, submit_report
from app.services.media import MAX_UPLOAD_BYTES, InvalidImage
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


@router.post("/reports/snap")
@limiter.limit("20/hour")
async def snap_report(request: Request,
                      lat: float | None = Query(default=None, ge=-90, le=90),
                      lng: float | None = Query(default=None, ge=-180, le=180),
                      user: CurrentUser = Depends(require_citizen())) -> dict:
    """Body: the ORIGINAL photo file (image/jpeg|png|webp), so its camera time and GPS can be read."""
    raw = await _read_photo(request)
    try:
        return await analyse(raw, (lat, lng) if lat is not None and lng is not None else None)
    except InvalidImage as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    except SnapRejected as exc:
        await _log_block(user, "AI Snap", exc)
        raise HTTPException(exc.status, str(exc)) from exc


@router.post("/reports/photo-check")
@limiter.limit("30/hour")
async def photo_check(request: Request, user: CurrentUser = Depends(require_citizen())) -> dict:
    """Report form: every photo passes the gate before a report can use it.
    Body: the ORIGINAL photo file, so its own data (AI labels, crop, size) can be read."""
    raw = await _read_photo(request)
    try:
        return await check_only(raw)
    except InvalidImage as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    except SnapRejected as exc:
        await _log_block(user, "report form", exc)
        raise HTTPException(exc.status, str(exc)) from exc


async def _read_photo(request: Request) -> bytes:
    if not (request.headers.get("content-type") or "").startswith("image/"):
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Send the photo as an image file.")
    raw = await request.body()
    if not raw:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "No photo received.")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Photo is larger than 5 MB.")
    return raw


async def _log_block(user: CurrentUser, where: str, exc: SnapRejected) -> None:
    if exc.evidence:  # a blocked photo, not a busy AI
        await record_audit("Invalid input", f"Photo blocked before any report ({where}): {exc.evidence}"[:1000],
                           actor_id=user.id)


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


@router.post("/cases/{ref}/resolve-snap")
@limiter.limit("20/hour")
async def resolve_snap(request: Request, ref: CaseRef,
                       lat: float | None = Query(default=None, ge=-90, le=90),
                       lng: float | None = Query(default=None, ge=-180, le=180),
                       user: CurrentUser = Depends(require_role("officer"))) -> dict:
    """Officer "Snap the fix": the ORIGINAL repair photo -> the agent writes and submits the resolution."""
    raw = await _read_photo(request)
    try:
        result = await resolve_with_photo(user, ref, raw, (lat, lng) if lat is not None and lng is not None else None,
                                          request.client.host if request.client else None)
    except InvalidImage as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    except SnapRejected as exc:
        await _log_block(user, f"repair photo for {ref}", exc)
        raise HTTPException(exc.status, str(exc)) from exc
    case = await get_grievance(ref, "officer")
    return {"result": result, "case": case}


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
