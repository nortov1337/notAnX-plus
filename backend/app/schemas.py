from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
)


def username_lower(value: str):
    return value.lower()


Username = Annotated[
    str,
    StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9_]{3,24}$"),
    AfterValidator(username_lower),
]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=48)]
Permission = Literal[
    "publish", "reply", "like", "moderate_posts", "manage_members", "manage_roles",
    "view_analytics", "view_audit_log",
]
Id = Annotated[int, Field(gt=0, le=2**63 - 1)]


class SignIn(BaseModel):
    username: Username
    password: Annotated[str, Field(min_length=1, max_length=128)]


class SignUp(SignIn):
    display_name: DisplayName
    password: Annotated[str, Field(min_length=10, max_length=128)]


class ProfileEdit(BaseModel):
    display_name: DisplayName
    bio: Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)]


class RoleBadge(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    color: str
    position: int
    is_owner: bool


class RoleView(RoleBadge):
    permissions: list[Permission]
    is_default: bool
    can_edit: bool
    can_delete: bool
    can_reorder: bool


class RoleEdit(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
    color: Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$")]
    permissions: set[Permission]


class RoleOrder(BaseModel):
    role_ids: list[Id]


class MemberRoles(BaseModel):
    role_ids: set[Id]


class UserView(BaseModel):
    id: int
    username: str
    display_name: str
    bio: str
    is_owner: bool
    created_at: datetime
    roles: list[RoleBadge]

    @classmethod
    def from_user(cls, user):
        return cls(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            bio=user.bio,
            is_owner=user.is_owner,
            created_at=user.created_at.replace(tzinfo=UTC),
            roles=sorted(user.roles, key=lambda role: role.position, reverse=True),
        )


class AccountView(UserView):
    permissions: list[Permission]
    can_access_admin: bool


class AdminMember(UserView):
    can_manage: bool
    editable_role_ids: list[int]


class PostCreate(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=280)]
    parent_id: Id | None = None


class PostView(BaseModel):
    id: int
    author: UserView
    text: str | None
    parent_id: int | None
    created_at: datetime
    likes: int
    replies: int
    reply_limit_reached: bool
    liked: bool
    can_delete: bool


class Page[T](BaseModel):
    items: list[T]
    next_cursor: int | None
