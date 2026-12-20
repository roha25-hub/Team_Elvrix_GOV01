"""Registration and sign-in with phone OTP.

POST /auth/otp/request  {purpose: register|login, phone, name?, aadhaar?, consent?}
POST /auth/otp/verify   {challengeId, code}  -> sets the HttpOnly session cookie
GET  /auth/me
POST /auth/logout
"""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from app.core.ratelimit import limiter
from app.core.security import (
    CurrentUser,
    clear_session_cookie,
    get_current_user,
    issue_session_token,
    set_session_cookie,
)
from app.services.auth import public_user, request_otp, revoke_session, verify_otp

router = APIRouter(prefix="/auth")


class OtpRequestIn(BaseModel):
    purpose: Literal["register", "login"]
    phone: str = Field(min_length=10, max_length=20)
    name: str | None = Field(default=None, max_length=80)
    aadhaar: str | None = Field(default=None, max_length=20)
    email: str | None = Field(default=None, max_length=120)
    consent: bool = False


class OtpVerifyIn(BaseModel):
    challengeId: str = Field(max_length=64)
    code: str = Field(max_length=10)


def _ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.post("/otp/request")
@limiter.limit("6/minute")
async def otp_request(request: Request, body: OtpRequestIn) -> dict:
    if body.purpose == "register" and not body.consent:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Please accept the consent statement to register.")
    return await request_otp(purpose=body.purpose, phone_raw=body.phone, name=body.name,
                             aadhaar_raw=body.aadhaar, client_ip=_ip(request), email_raw=body.email)


@router.post("/otp/verify")
@limiter.limit("10/minute")
async def otp_verify(request: Request, response: Response, body: OtpVerifyIn) -> dict:
    user, session_id, expires_at = await verify_otp(
        challenge_id=body.challengeId, code=body.code, client_ip=_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    set_session_cookie(response, issue_session_token(UUID(user["id"]), session_id, expires_at))
    return {"user": user}


@router.get("/me")
async def me(user: CurrentUser | None = Depends(get_current_user)) -> dict:
    # Being signed out is a normal state here, so answer 200 with user=null instead of a
    # 401 (which browsers print as a red console error on every page load).
    if user is None or user.id is None:
        return {"user": None}
    return {"user": public_user({"id": user.id, "full_name": user.full_name, "phone": user.phone,
                                 "aadhaar_last4": user.aadhaar_last4, "role": user.role,
                                 "department_name": user.department_name, "email": user.email})}


@router.post("/logout")
async def logout(response: Response, user: CurrentUser | None = Depends(get_current_user)) -> dict:
    if user is not None and user.session_id is not None:
        await revoke_session(user.session_id)
    clear_session_cookie(response)
    return {"ok": True}
