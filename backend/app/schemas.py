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


def profile_image_url(user_id: int, kind: str, updated: datetime | None):
    if updated is None:
        return None
    version = int(updated.replace(tzinfo=UTC).timestamp() * 1000)
    return f"/api/users/{user_id}/{kind}?v={version}"


Username = Annotated[
    str,
    StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9_]{3,24}$"),
    AfterValidator(username_lower),
]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=48)]
Permission = Literal[
    "publish", "reply", "like", "moderate_posts", "manage_members", "manage_roles",
    "view_analytics", "view_audit_log", "review_reports", "view_visitor_info",
]
PrivacyChoice = Literal["everyone", "friends_of_friends", "nobody"]
FriendState = Literal["none", "outgoing", "incoming", "friends"]
Id = Annotated[int, Field(gt=0, le=2**63 - 1)]
Password = Annotated[str, Field(min_length=1, max_length=128)]
MessageText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
NewPassword = Annotated[str, Field(min_length=10, max_length=128)]
SessionId = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]


class SignIn(BaseModel):
    username: Username
    password: Password


class SignUp(SignIn):
    display_name: DisplayName
    password: NewPassword


class UsernameEdit(BaseModel):
    username: Username
    current_password: Password


class PasswordConfirmation(BaseModel):
    current_password: Password


class PasswordEdit(PasswordConfirmation):
    new_password: NewPassword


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
    avatar_url: str | None
    banner_url: str | None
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
            avatar_url=profile_image_url(user.id, "avatar", user.avatar_updated),
            banner_url=profile_image_url(user.id, "banner", user.banner_updated),
            is_owner=user.is_owner,
            created_at=user.created_at.replace(tzinfo=UTC),
            roles=sorted(user.roles, key=lambda role: role.position, reverse=True),
        )


class ProfileView(UserView):
    followers: int
    following: int
    is_following: bool
    friends: int
    friend_state: FriendState
    can_send_friend_request: bool
    can_message: bool


class AccountView(UserView):
    permissions: list[Permission]
    can_access_admin: bool
    dm_privacy: PrivacyChoice
    friend_request_privacy: PrivacyChoice
    friend_requests: int


class PrivacyEdit(BaseModel):
    dm_privacy: PrivacyChoice
    friend_request_privacy: PrivacyChoice


class SessionView(BaseModel):
    id: SessionId
    user_agent: str | None
    current: bool
    created_at: datetime
    expires_at: datetime


class ExportedPost(BaseModel):
    id: int
    parent_id: int | None
    text: str
    created_at: datetime


class AccountExport(BaseModel):
    profile: UserView
    previous_usernames: list[str]
    posts: list[ExportedPost]
    liked_post_ids: list[int]


class AdminMember(UserView):
    can_manage: bool
    editable_role_ids: list[int]


class PostCreate(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=280)]
    parent_id: Id | None = None


class AttachmentView(BaseModel):
    id: int
    name: str


class PostSummary(BaseModel):
    id: int
    author: UserView
    text: str | None
    parent_id: int | None
    created_at: datetime
    likes: int
    replies: int
    reply_limit_reached: bool
    liked: bool
    saved: bool
    can_delete: bool
    attachments: list[AttachmentView]


class PostView(PostSummary):
    top_reply: PostSummary | None = None


class MessageView(BaseModel):
    id: int
    text: str
    created_at: datetime
    mine: bool


class ConversationSummary(BaseModel):
    user: UserView
    last_message: str
    last_message_at: datetime
    last_from_me: bool
    unread: int


class ConversationView(BaseModel):
    user: UserView
    messages: list[MessageView]
    can_send: bool
    has_more: bool


class Page[T](BaseModel):
    items: list[T]
    next_cursor: int | None
