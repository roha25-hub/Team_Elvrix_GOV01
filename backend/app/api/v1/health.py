from fastapi import APIRouter

from app.db.pool import get_pool

router = APIRouter()


@router.get("/health")
async def health() -> dict:
    """Is the process up?"""
    return {"status": "ok"}


@router.get("/health/ready")
async def ready() -> dict:
    """Can we reach the database? (Returns 503 via the global handler if not.)"""
    async with get_pool().connection() as conn:
        await conn.execute("select 1")
    return {"status": "ready"}
