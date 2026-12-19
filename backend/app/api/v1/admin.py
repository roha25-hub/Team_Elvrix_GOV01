"""Administrator console API (role: admin).

GET   /admin/overview                         totals + every city and its import status
POST  /admin/cities                           add a city and import its departments with Olostep
POST  /admin/cities/{id}/import               run the import again
GET   /admin/cities/{id}/departments          departments of a city
POST  /admin/departments                      add a department by hand
PATCH /admin/departments/{id}                 change categories, deadline, contacts, active
GET   /admin/staff                            staff accounts
POST  /admin/staff                            create a staff account (officer / approver / admin)
PATCH /admin/staff/{id}                       change role or department, (de)activate
"""

from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.core.ratelimit import limiter
from app.core.security import CurrentUser, require_role
from app.services import admin

router = APIRouter(prefix="/admin")
Admin = Depends(require_role("admin"))


def _ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/overview")
async def overview(user: CurrentUser = Admin) -> dict:
    return await admin.overview()


@router.post("/cities", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("10/hour")
async def add_city(request: Request, body: admin.CityIn, user: CurrentUser = Admin) -> dict:
    return await admin.add_city(user, body, _ip(request))


@router.post("/cities/{jurisdiction_id}/import", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("10/hour")
async def reimport(request: Request, jurisdiction_id: UUID, user: CurrentUser = Admin) -> dict:
    return await admin.reimport(user, jurisdiction_id, _ip(request))


@router.get("/cities/{jurisdiction_id}/departments")
async def departments(jurisdiction_id: UUID, user: CurrentUser = Admin) -> list[dict]:
    return await admin.departments(jurisdiction_id)


@router.post("/departments", status_code=status.HTTP_201_CREATED)
async def add_department(request: Request, body: admin.DepartmentIn, user: CurrentUser = Admin) -> dict:
    return await admin.add_department(user, body, _ip(request))


@router.patch("/departments/{department_id}")
async def update_department(request: Request, department_id: UUID, body: admin.DepartmentPatch, user: CurrentUser = Admin) -> dict:
    await admin.update_department(user, department_id, body, _ip(request))
    return {"ok": True}


@router.get("/staff")
async def staff(user: CurrentUser = Admin) -> list[dict]:
    return await admin.staff()


@router.post("/staff", status_code=status.HTTP_201_CREATED)
@limiter.limit("30/hour")
async def add_staff(request: Request, body: admin.StaffIn, user: CurrentUser = Admin) -> dict:
    return await admin.add_staff(user, body, _ip(request))


@router.patch("/staff/{staff_id}")
async def update_staff(request: Request, staff_id: UUID, body: admin.StaffPatch, user: CurrentUser = Admin) -> dict:
    await admin.update_staff(user, staff_id, body, _ip(request))
    return {"ok": True}
