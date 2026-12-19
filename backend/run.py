"""Start the API:  python run.py   (from the backend/ folder)

On Windows the async PostgreSQL driver needs the "selector" event loop,
which is why we start uvicorn from here instead of the `uvicorn` command."""

import asyncio
import sys

import uvicorn

from app.core.config import get_settings


def main() -> None:
    settings = get_settings()
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    config = uvicorn.Config(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        proxy_headers=True,
        forwarded_allow_ips=settings.forwarded_allow_ips,
        server_header=False,
        log_level="info",
    )
    asyncio.run(uvicorn.Server(config).serve())


if __name__ == "__main__":
    main()
