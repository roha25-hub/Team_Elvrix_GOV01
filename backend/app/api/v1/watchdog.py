"""Watchdog agent: status for the Command Center, and a manual "Run Watchdog Cycle".

GET  /watchdog        recent cycles + problems flagged in the last 24 h (approver, admin)
POST /watchdog/run    run one cycle now (approver, admin)
"""

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.agents.watchdog import AlreadyRunning, overview, run_cycle
from app.core.ratelimit import limiter
from app.core.security import CurrentUser, require_role

router = APIRouter()


@router.get("/watchdog")
async def watchdog_status(user: CurrentUser = Depends(require_role("approver"))) -> dict:
    return await overview()


@router.post("/watchdog/run")
@limiter.limit("6/hour")
async def watchdog_run(request: Request, user: CurrentUser = Depends(require_role("approver"))) -> dict:
    try:
        result = await run_cycle("manual", user.id)
    except AlreadyRunning as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, "A watchdog cycle is already running. Try again in a minute.") from exc
    return {"result": result, **await overview()}
