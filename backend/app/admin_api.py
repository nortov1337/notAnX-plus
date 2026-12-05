from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select

from .dependencies import Db, SignedIn
from .models import User
from .roles import Roles
from .schemas import AdminMember, Id, MemberRoles, Page, RoleEdit, RoleOrder, RoleView


router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/roles")
def list_roles(db: Db, access: SignedIn) -> list[RoleView]:
    if not access.permissions.intersection({"manage_roles", "manage_members"}):
        raise HTTPException(403, "У вашей роли нет доступа к настройкам ролей.")
    roles = Roles(db, access)
    return [roles.view(role) for role in roles.ordered()]


@router.post("/roles", status_code=201)
def create_role(details: RoleEdit, db: Db, access: SignedIn) -> RoleView:
    access.require("manage_roles")
    return Roles(db, access).create(details)


@router.put("/roles/order", status_code=204)
def reorder_roles(details: RoleOrder, db: Db, access: SignedIn):
    access.require("manage_roles")
    Roles(db, access).reorder(details.role_ids)


@router.patch("/roles/{role_id}")
def edit_role(role_id: Id, details: RoleEdit, db: Db, access: SignedIn) -> RoleView:
    access.require("manage_roles")
    return Roles(db, access).edit(role_id, details)


@router.delete("/roles/{role_id}", status_code=204)
def delete_role(role_id: Id, db: Db, access: SignedIn):
    access.require("manage_roles")
    Roles(db, access).remove(role_id)


@router.get("/members")
def list_members(
    db: Db,
    access: SignedIn,
    q: Annotated[str, Query(max_length=24)] = "",
    before: Id | None = None,
) -> Page[AdminMember]:
    access.require("manage_members")
    roles = Roles(db, access)
    assignable = roles.assignable()
    statement = select(User)
    query = q.strip().lstrip("@").lower()
    if query:
        statement = statement.where(User.username.contains(query, autoescape=True))
    if before is not None:
        statement = statement.where(User.id < before)
    rows = db.scalars(statement.order_by(User.id.desc()).limit(21)).all()
    return Page[AdminMember](
        items=[roles.member_view(member, assignable) for member in rows[:20]],
        next_cursor=rows[19].id if len(rows) > 20 else None,
    )


@router.put("/members/{member_id}/roles")
def set_member_roles(member_id: Id, details: MemberRoles, db: Db, access: SignedIn) -> AdminMember:
    access.require("manage_members")
    member = db.get(User, member_id)
    if member is None:
        raise HTTPException(404, "Участник не найден.")
    return Roles(db, access).set_member_roles(member, details.role_ids)
