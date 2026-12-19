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
        # Supabase's pooler (and home routers) drop idle connections. So:
        #   check        - every connection is tested before it is handed out; a dead one is
        #                  replaced silently instead of failing the user's request
        #   max_idle     - idle connections are closed before the server would drop them
        #   max_lifetime - connections are renewed regularly
        #   keepalives   - TCP keep-alive packets stop silent drops in between
        check=AsyncConnectionPool.check_connection,
        max_idle=60,
        max_lifetime=600,
        # prepare_threshold=None keeps it compatible with Supabase's connection pooler.
        kwargs={"row_factory": dict_row, "autocommit": True, "prepare_threshold": None,
                "keepalives": 1, "keepalives_idle": 30, "keepalives_interval": 10, "keepalives_count": 3},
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
