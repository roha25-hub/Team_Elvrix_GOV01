"""One shared async connection pool. All SQL uses parameters (%s / %(name)s), never
string formatting, so user input can't inject SQL."""

import logging

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.core.config import get_settings

logger = logging.getLogger(__name__)
_pool: AsyncConnectionPool | None = None


class DatabaseUnavailable(RuntimeError):
    pass


async def open_pool() -> None:
    global _pool
    settings = get_settings()
    if settings.database_url is None:
        logger.warning("DATABASE_URL is not set; database features are disabled.")
        return
    _pool = AsyncConnectionPool(
        conninfo=settings.database_url.get_secret_value(),
        min_size=1,
        max_size=settings.db_pool_max,
        open=False,
        # prepare_threshold=None keeps it compatible with Supabase's connection pooler.
        kwargs={"row_factory": dict_row, "autocommit": True, "prepare_threshold": None},
    )
    await _pool.open(wait=True, timeout=20)
    logger.info("Database pool opened.")


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def get_pool() -> AsyncConnectionPool:
    if _pool is None:
        raise DatabaseUnavailable("Database is not configured or not reachable.")
    return _pool
