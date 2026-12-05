from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from .admin_schemas import AdminOverview, AuditAction, AuditView, ReportDecision, ReportStatus, ReportView, VisitorView
from .analytics import community_overview
from .audit import audit_page
from .auth import Accounts
from .dependencies import Db, SignedIn
from .models import User
from .reports import Reports
from .roles import Roles
from .schemas import AdminMember, Id, MemberRoles, Page, RoleEdit, RoleOrder, RoleView
from .visitors import visitor_page


router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/overview")
def overview(db: Db, access: SignedIn, days: Annotated[int, Query(ge=1, le=90)] = 14) -> AdminOverview:
    access.require("view_analytics")
    return community_overview(db, days)


@router.get("/audit")
def list_audit(
    db: Db, access: SignedIn, before: Id | None = None,
    action: AuditAction | None = None, actor: Annotated[str, Query(max_length=25)] = "",
) -> Page[AuditView]:
    access.require("view_audit_log")
    return audit_page(db, before, action, actor)


@router.get("/info")
def visitor_info(
    db: Db, access: SignedIn, before: Id | None = None, q: Annotated[str, Query(max_length=45)] = "",
) -> Page[VisitorView]:
    if not access.is_owner:
        raise HTTPException(403, "Only the Owner can view visitor information.")
    return visitor_page(db, before, q)


@router.get("/reports")
def list_reports(
    db: Db, access: SignedIn, before: Id | None = None, status: ReportStatus | None = None,
) -> Page[ReportView]:
    access.require("moderate_posts")
    return Reports(db, access).page(before, status)


@router.patch("/reports/{report_id}", status_code=204)
def resolve_report(report_id: Id, decision: ReportDecision, db: Db, access: SignedIn):
    access.require("moderate_posts")
    Reports(db, access).decide(report_id, decision)


@router.get("/roles")
def list_roles(db: Db, access: SignedIn) -> list[RoleView]:
    if not access.permissions.intersection({"manage_roles", "manage_members"}):
        raise HTTPException(403, "You do not have access to role settings.")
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
    q: Annotated[str, Query(max_length=25)] = "",
    before: Id | None = None,
    role_id: Id | None = None,
) -> Page[AdminMember]:
    access.require("manage_members")
    roles = Roles(db, access)
    assignable = roles.assignable()
    rows = Accounts(db).search(q, before, 21, role_id=role_id)
    return Page[AdminMember](
        items=[roles.member_view(member, assignable) for member in rows[:20]],
        next_cursor=rows[19].id if len(rows) > 20 else None,
    )


@router.put("/members/{member_id}/roles")
def set_member_roles(member_id: Id, details: MemberRoles, db: Db, access: SignedIn) -> AdminMember:
    access.require("manage_members")
    member = db.get(User, member_id)
    if member is None:
        raise HTTPException(404, "Member not found.")
    return Roles(db, access).set_member_roles(member, details.role_ids)
