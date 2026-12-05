from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .audit import record_admin_event
from .models import OWNER_ROLE_KEY, Role, User
from .permissions import EVERYONE, Access
from .schemas import AdminMember, RoleEdit, RoleView, UserView


class Roles:
    def __init__(self, db: Session, access: Access):
        self.db = db
        self.access = access

    def ordered(self):
        return self.db.scalars(select(Role).order_by(Role.position.desc())).all()

    def view(self, role: Role):
        is_default = role.position == 0
        can_edit = self.access.can_manage_role(role)
        return RoleView(
            id=role.id,
            name=role.name,
            color=role.color,
            position=role.position,
            is_owner=role.is_owner,
            permissions=role.permissions,
            is_default=is_default,
            can_edit=can_edit,
            can_delete=can_edit and not is_default,
            can_reorder=can_edit and not is_default,
        )

    def _editable(self, role_id: int):
        role = self.db.get(Role, role_id)
        if role is None:
            raise HTTPException(404, "Role not found.")
        if not self.access.can_manage_role(role):
            raise HTTPException(403, "You cannot manage this role.")
        return role

    def _validate_details(self, details: RoleEdit, role: Role | None = None):
        if role is not None and role.position == 0:
            if details.name != EVERYONE:
                raise HTTPException(422, "The default role cannot be renamed.")
            return

        existing = set(role.permissions) if role is not None else set()
        if not (details.permissions - existing) <= self.access.permissions:
            raise HTTPException(403, "You can only grant permissions you already have.")
        key = details.name.casefold()
        duplicate = self.db.scalar(select(Role).where(Role.name_key == key))
        if key in {EVERYONE, OWNER_ROLE_KEY} or (duplicate is not None and duplicate.id != getattr(role, "id", None)):
            raise HTTPException(409, "A role with that name already exists.")

    def create(self, details: RoleEdit):
        self._validate_details(details)
        self.db.execute(
            update(Role).where(Role.position > 0, Role.name_key != OWNER_ROLE_KEY)
            .values(position=Role.position + 1)
        )
        role = Role(
            name=details.name,
            name_key=details.name.casefold(),
            color=details.color,
            position=1,
            permissions=sorted(details.permissions),
        )
        self.db.add(role)
        self.db.flush()
        record_admin_event(self.db, self.access.user, "role_created", role.name)
        return self.view(role)

    def edit(self, role_id: int, details: RoleEdit):
        role = self._editable(role_id)
        self._validate_details(details, role)
        name = role.name
        permissions = sorted(details.permissions)
        changes = []
        if name != details.name:
            changes.append(f"Renamed to {details.name}")
        if role.color != details.color:
            changes.append(f"Color changed to {details.color}")
        added = sorted(details.permissions - set(role.permissions))
        removed = sorted(set(role.permissions) - details.permissions)
        if added:
            changes.append(f"Granted: {', '.join(added)}")
        if removed:
            changes.append(f"Revoked: {', '.join(removed)}")
        role.name = details.name
        role.name_key = details.name.casefold()
        role.color = details.color
        role.permissions = permissions
        if changes:
            record_admin_event(self.db, self.access.user, "role_edited", name, " · ".join(changes))
        return self.view(role)

    def remove(self, role_id: int):
        role = self._editable(role_id)
        if role.position == 0:
            raise HTTPException(403, "The default role cannot be deleted.")
        self.db.delete(role)
        record_admin_event(self.db, self.access.user, "role_deleted", role.name)

    def reorder(self, role_ids: list[int]):
        movable = {
            role.id: role
            for role in self.ordered()
            if role.position > 0 and self.access.can_manage_role(role)
        }
        if len(role_ids) != len(movable) or set(role_ids) != movable.keys():
            raise HTTPException(409, "The list of available roles has changed. Refresh the page.")
        if role_ids == list(movable):
            return

        positions = sorted((role.position for role in movable.values()), reverse=True)
        for role_id, position in zip(role_ids, positions, strict=True):
            movable[role_id].position = position
        record_admin_event(
            self.db, self.access.user, "roles_reordered", "Role hierarchy",
            " → ".join(movable[role_id].name for role_id in role_ids),
        )

    def member_view(self, member: User, assignable: list[int]):
        can_manage = self.access.can_act_on(member, "manage_members")
        return AdminMember(
            **UserView.from_user(member).model_dump(),
            can_manage=can_manage,
            editable_role_ids=assignable if can_manage else [],
        )

    def assignable(self):
        return [role.id for role in self.ordered() if self.access.can_assign_role(role)]

    def set_member_roles(self, member: User, role_ids: set[int]):
        if not self.access.can_act_on(member, "manage_members"):
            raise HTTPException(403, "You cannot change this member's roles.")

        assignable = set(self.assignable())
        current = {role.id for role in member.roles}
        changed = current ^ role_ids
        if not changed <= assignable:
            raise HTTPException(403, "You can only change roles you can manage.")
        if changed:
            ordered = self.ordered()
            member.roles = [role for role in ordered if role.id in role_ids]
            changes = [
                f"{'Assigned' if role.id in role_ids else 'Removed'} {role.name}"
                for role in ordered if role.id in changed
            ]
            record_admin_event(
                self.db, self.access.user, "member_roles_changed", f"@{member.username}", " · ".join(changes),
            )
        return self.member_view(member, sorted(assignable))
