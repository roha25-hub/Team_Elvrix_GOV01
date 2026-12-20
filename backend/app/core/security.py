"""Who is calling?

Login gives the browser an HttpOnly, SameSite=Strict cookie holding a signed token.
JavaScript can't read it (XSS can't steal it) and other sites can't send it (CSRF).
Every request re-checks the session row, so logout and account deactivation take
effect immediately. Roles come from our `profiles` table, never from the token."""

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Request, Response, status

from app.core.config import Role, get_settings
from app.core.crypto import SecretNotConfigured, derive_key
from app.db.pool import get_pool
from app.services.audit import record_audit

logger = logging.getLogger(__name__)

ROLE_RANK: dict[str, int] = {"citizen": 0, "officer": 1, "approver": 2, "admin": 3}
COOKIE_NAME = "cr_session"
COOKIE_PATH = "/api"


@dataclass(frozen=True)
class CurrentUser:
    id: UUID | None
    role: Role
    department_id: UUID | None
    full_name: str | None
    phone: str | None = None
    aadhaar_last4: str | None = None
    department_name: str | None = None
    session_id: UUID | None = None
    email: str | None = None

    def at_least(self, role: Role) -> bool:
        return ROLE_RANK[self.role] >= ROLE_RANK[role]

    @property
    def display_name(self) -> str:
        return self.full_name or "Authorised user"


def issue_session_token(user_id: UUID, session_id: UUID, expires_at: datetime) -> str:
    claims = {"sub": str(user_id), "sid": str(session_id), "exp": expires_at, "iat": datetime.now(timezone.utc), "typ": "session"}
    return jwt.encode(claims, derive_key("session"), algorithm="HS256")


def set_session_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        COOKIE_NAME, token,
        max_age=settings.session_hours * 3600,
        httponly=True, samesite="strict", secure=not settings.is_dev, path=COOKIE_PATH,
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, path=COOKIE_PATH, httponly=True, samesite="strict")


def session_expiry() -> datetime:
    return datetime.now(timezone.utc) + timedelta(hours=get_settings().session_hours)


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


async def get_current_user(request: Request) -> CurrentUser | None:
    settings = get_settings()
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        if settings.is_dev and settings.dev_fake_role:
            return CurrentUser(id=None, role=settings.dev_fake_role, department_id=None, full_name="Development user")
        return None

    try:
        claims = jwt.decode(token, derive_key("session"), algorithms=["HS256"], options={"require": ["exp", "sub", "sid"]})
        user_id, session_id = UUID(claims["sub"]), UUID(claims["sid"])
    except jwt.ExpiredSignatureError:
        return None
    except SecretNotConfigured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Sign-in is not configured on the server.")
    except (jwt.PyJWTError, KeyError, ValueError):
        await record_audit("Authorization denied", "Tampered or invalid session cookie", client_ip=_client_ip(request))
        return None

    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select p.id, p.role::text as role, p.department_id, p.full_name, p.phone, p.aadhaar_last4,
                      p.email, d.name as department_name
               from public.sessions s
               join public.profiles p on p.id = s.user_id
               left join public.departments d on d.id = p.department_id
               where s.id = %s and s.user_id = %s and s.revoked_at is null and s.expires_at > now() and p.is_active""",
            (session_id, user_id),
        )
        row = await cur.fetchone()
    if row is None:
        return None
    return CurrentUser(
        id=row["id"], role=row["role"], department_id=row["department_id"], full_name=row["full_name"] or None,
        phone=row["phone"], aadhaar_last4=row["aadhaar_last4"], department_name=row["department_name"],
        session_id=session_id, email=row["email"],
    )


def require_citizen():
    """Citizen-only actions (report, dispute, own case list). Staff use a separate personal
    citizen account for their own complaints, so official and personal activity never mix."""
    base = require_role("citizen")

    async def dependency(request: Request, user: CurrentUser = Depends(base)) -> CurrentUser:
        if user.role != "citizen":
            await record_audit("Authorization denied", f"Staff ({user.role}) tried citizen action {request.method} {request.url.path}",
                               actor_id=user.id, client_ip=_client_ip(request))
            raise HTTPException(status.HTTP_403_FORBIDDEN,
                                "Staff accounts cannot use the citizen portal. Use a personal citizen account to report issues.")
        return user

    return dependency


def require_role(min_role: Role):
    """Dependency factory: `user = Depends(require_role("officer"))`."""

    async def dependency(request: Request, user: CurrentUser | None = Depends(get_current_user)) -> CurrentUser:
        if user is None:
            await record_audit("Authorization denied", f"Anonymous {request.method} {request.url.path}", client_ip=_client_ip(request))
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in required.")
        if not user.at_least(min_role):
            await record_audit(
                "Authorization denied",
                f"Role {user.role} tried {request.method} {request.url.path} (needs {min_role})",
                actor_id=user.id, client_ip=_client_ip(request),
            )
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission for this action.")
        return user

    return dependency
