"""In-app notifications for the signed-in user (citizen or staff).

GET  /notifications          latest 30 + unread count
POST /notifications/read     mark some (ids) or all as read
"""

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.core.ratelimit import limiter
from app.core.security import CurrentUser, require_role
from app.db.pool import get_pool
from app.services import notifications

router = APIRouter()


class ReadIn(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=100)


@router.get("/notifications")
@limiter.limit("120/minute")
async def list_notifications(request: Request, user: CurrentUser = Depends(require_role("citizen"))) -> dict:
    if user.id is None:
        return {"unread": 0, "items": []}
    async with get_pool().connection() as conn:
        return await notifications.list_for(conn, user.id)


@router.post("/notifications/read")
async def read_notifications(body: ReadIn, user: CurrentUser = Depends(require_role("citizen"))) -> dict:
    if user.id is not None:
        async with get_pool().connection() as conn:
            await notifications.mark_read(conn, user.id, body.ids)
    return {"ok": True}
