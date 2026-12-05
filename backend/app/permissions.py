from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Role, User


EVERYONE = "@everyone"
BASE_PERMISSIONS = frozenset({"publish", "reply", "like"})
ADMIN_PERMISSIONS = frozenset({
    "moderate_posts", "manage_members", "manage_roles", "view_analytics", "view_audit_log",
    "review_reports", "view_visitor_info",
})
ALL_PERMISSIONS = BASE_PERMISSIONS | ADMIN_PERMISSIONS


class Access:
    def __init__(self, db: Session, user: User | None):
        self.user = user
        self.everyone = db.scalar(select(Role).where(Role.name_key == EVERYONE))
        self.permissions = self._effective_permissions()

    @property
    def is_owner(self):
        return self.user is not None and self.user.is_owner

    @staticmethod
    def rank(user: User):
        return max((role.position for role in user.roles), default=0)

    def _effective_permissions(self):
        if self.user is None:
            return frozenset()
        if self.is_owner:
            return ALL_PERMISSIONS
        inherited = frozenset(self.everyone.permissions)
        return inherited.union(*(role.permissions for role in self.user.roles))

    def require(self, permission: str):
        if self.user is None:
            raise HTTPException(401, "Sign in to continue.")
        if permission not in self.permissions:
            raise HTTPException(403, "Your role does not grant this permission.")

    def can_manage_role(self, role: Role):
        return (
            "manage_roles" in self.permissions
            and not role.is_owner
            and (self.is_owner or 0 < role.position < self.rank(self.user))
        )

    def can_assign_role(self, role: Role):
        return (
            "manage_members" in self.permissions
            and not role.is_owner
            and role.position > 0
            and (self.is_owner or role.position < self.rank(self.user))
            and set(role.permissions) <= self.permissions
        )

    def can_act_on(self, target: User, permission: str):
        return (
            permission in self.permissions
            and not target.is_owner
            and target.id != self.user.id
            and (self.is_owner or self.rank(target) < self.rank(self.user))
        )
