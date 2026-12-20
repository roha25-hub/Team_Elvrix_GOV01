from fastapi import APIRouter

from app.api.v1 import account, admin, auth, cases, grievances, health, integrity, notifications, watchdog

api_router = APIRouter()
api_router.include_router(health.router, tags=["health"])
api_router.include_router(auth.router, tags=["auth"])
api_router.include_router(grievances.router, tags=["grievances"])
api_router.include_router(cases.router, tags=["cases"])
api_router.include_router(notifications.router, tags=["notifications"])
api_router.include_router(account.router, tags=["account"])
api_router.include_router(admin.router, tags=["admin"])
api_router.include_router(watchdog.router, tags=["watchdog"])
api_router.include_router(integrity.router, tags=["integrity"])
