"""FastAPI application: wires middleware, error handlers and routes together."""

import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.agents import watchdog
from app.api.v1 import api_router
from app.core.config import get_settings
from app.core.crypto import SecretNotConfigured
from app.core.logging import setup_logging
from app.core.middleware import (
    BodySizeLimitMiddleware,
    OriginCheckMiddleware,
    RetryReadsOnDroppedConnection,
    SecurityHeadersMiddleware,
)
from app.core.ratelimit import limiter
from app.db.pool import DatabaseUnavailable, close_pool, open_pool
from app.services import directory, sla
from app.services.audit import record_audit
from app.services.auth import AuthError
from app.services.case_actions import ActionError
from app.services.identity import InvalidIdentity
from app.services.media import InvalidImage
from app.services.sms import SmsError

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    background: list[asyncio.Task] = []
    try:
        await open_pool()
        background.append(asyncio.create_task(sla.run_forever(), name="deadline-check"))
        background.append(asyncio.create_task(watchdog.run_forever(), name="watchdog"))
        await directory.resume_pending()
    except Exception:
        # Start anyway so /health works; DB routes answer 503 until it is reachable.
        logger.exception("Could not connect to the database")
    yield
    for task in background:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
    await close_pool()


def _detail(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"detail": message})


def create_app() -> FastAPI:
    setup_logging()
    settings = get_settings()

    app = FastAPI(
        title="CivicResolve API",
        version="0.2.0",
        lifespan=lifespan,
        # API docs only in development (no attack-surface map in production).
        docs_url="/docs" if settings.is_dev else None,
        redoc_url=None,
        openapi_url="/openapi.json" if settings.is_dev else None,
    )

    # Middleware: the last one added runs first on each request.
    app.state.limiter = limiter
    app.add_middleware(RetryReadsOnDroppedConnection)  # innermost: wraps only the route itself
    app.add_middleware(SlowAPIMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH"],
        allow_headers=["Content-Type"],
        max_age=600,
    )
    app.add_middleware(OriginCheckMiddleware, allowed_origins=settings.cors_origin_list)
    site_root = _site_root(settings.frontend_dir)
    app.add_middleware(
        SecurityHeadersMiddleware, hsts=not settings.is_dev,
        site_outside=settings.api_prefix if site_root else None,
    )
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_body_bytes)

    @app.exception_handler(RateLimitExceeded)
    async def too_many(request: Request, exc: RateLimitExceeded) -> JSONResponse:
        return _detail(429, "Too many requests. Please wait a moment and try again.")

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request: Request, exc: RequestValidationError) -> JSONResponse:
        # Never echo the submitted values back (they may contain personal data).
        errors = [{"loc": e.get("loc"), "msg": e.get("msg"), "type": e.get("type")} for e in exc.errors()]
        await record_audit(
            "Invalid input",
            f"{request.method} {request.url.path}: {len(errors)} validation error(s)",
            client_ip=request.client.host if request.client else None,
        )
        return JSONResponse(status_code=422, content={"detail": errors})

    @app.exception_handler(AuthError)
    async def auth_error(request: Request, exc: AuthError) -> JSONResponse:
        return _detail(exc.status_code, exc.message)

    @app.exception_handler(ActionError)
    async def action_error(request: Request, exc: ActionError) -> JSONResponse:
        return _detail(exc.status_code, exc.message)

    @app.exception_handler(InvalidIdentity)
    async def invalid_identity(request: Request, exc: InvalidIdentity) -> JSONResponse:
        return _detail(422, str(exc))

    @app.exception_handler(InvalidImage)
    async def invalid_image(request: Request, exc: InvalidImage) -> JSONResponse:
        return _detail(422, str(exc))

    @app.exception_handler(SmsError)
    async def sms_error(request: Request, exc: SmsError) -> JSONResponse:
        return _detail(503, "We couldn't send the SMS right now. Please try again shortly.")

    @app.exception_handler(SecretNotConfigured)
    async def no_secret(request: Request, exc: SecretNotConfigured) -> JSONResponse:
        return _detail(503, "Sign-in is not configured on the server.")

    @app.exception_handler(DatabaseUnavailable)
    async def db_unavailable(request: Request, exc: DatabaseUnavailable) -> JSONResponse:
        return _detail(503, "Service temporarily unavailable.")

    @app.exception_handler(Exception)
    async def unexpected(request: Request, exc: Exception) -> JSONResponse:
        # Full details go to our logs only; the client gets a generic message.
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return _detail(500, "Internal server error.")

    app.include_router(api_router, prefix=settings.api_prefix)
    if site_root:
        _serve_site(app, site_root, settings.api_prefix)
    return app


def _site_root(folder: str | None) -> Path | None:
    """The built website folder, when this server should serve it (desktop app only)."""
    if not folder:
        return None
    root = Path(folder).resolve()
    return root if (root / "index.html").is_file() else None


def _serve_site(app: FastAPI, root: Path, api_prefix: str) -> None:
    """Serve the built website; unknown paths get index.html so in-app links work."""
    api = api_prefix.strip("/") + "/"
    index = root / "index.html"

    @app.get("/{path:path}", include_in_schema=False)
    async def site(path: str):
        if (path + "/").startswith(api):
            return _detail(404, "Not Found")
        target = (root / path).resolve()
        if path and target.is_file() and target.is_relative_to(root):
            return FileResponse(target)
        if "." in path.rsplit("/", 1)[-1]:
            return _detail(404, "Not Found")  # a missing file, not a page
        return FileResponse(index)


app = create_app()
