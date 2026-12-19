"""The signed-in citizen's own data (DPDP Act 2023).

GET  /account/export   download everything we hold about you
POST /account/delete   erase your personal data and close the account (body: {"confirm": "DELETE"})
"""

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field

from app.core.ratelimit import limiter
from app.core.security import CurrentUser, clear_session_cookie, require_role
from app.services import account

router = APIRouter()


class DeleteIn(BaseModel):
    confirm: str = Field(pattern="^DELETE$")


@router.get("/account/export")
@limiter.limit("10/hour")
async def export_account(request: Request, user: CurrentUser = Depends(require_role("citizen"))) -> dict:
    account.require_citizen_session(user)
    return await account.export(user)


@router.post("/account/delete")
@limiter.limit("5/hour")
async def delete_account(request: Request, response: Response, body: DeleteIn,
                         user: CurrentUser = Depends(require_role("citizen"))) -> dict:
    account.require_citizen_session(user)
    await account.delete(user, request.client.host if request.client else None)
    clear_session_cookie(response)
    return {"ok": True}
