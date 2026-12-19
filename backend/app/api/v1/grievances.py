"""Read cases.

GET /grievances?workspace=citizen  -> the signed-in citizen's own cases
GET /grievances?workspace=officer  -> staff queue (officers: own department only)
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.core.security import CurrentUser, get_current_user
from app.services.audit import record_audit
from app.services.grievances import list_grievances

router = APIRouter()


@router.get("/grievances")
async def grievances(
    request: Request,
    workspace: Literal["citizen", "officer"] = Query("citizen"),
    user: CurrentUser | None = Depends(get_current_user),
) -> list[dict]:
    ip = request.client.host if request.client else None
    if user is None:
        if workspace == "officer":
            await record_audit("Authorization denied", "Anonymous request for the officer workspace", client_ip=ip)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in required.")
    if workspace == "citizen" and user.role != "citizen":
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "Staff accounts cannot use the citizen portal. Use a personal citizen account to report issues.")
    if workspace == "officer" and not user.at_least("officer"):
        await record_audit("Authorization denied", f"{user.role} requested the officer workspace", actor_id=user.id, client_ip=ip)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Officer access required.")
    return await list_grievances(user, workspace)
