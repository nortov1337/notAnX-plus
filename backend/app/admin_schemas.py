from datetime import date
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, StringConstraints


PostKind = Literal["all", "posts", "replies"]
ReportCategory = Literal["spam", "abuse", "private_information", "other"]
ReportStatus = Literal["open", "dismissed", "removed"]
AuditAction = Literal[
    "role_created", "role_edited", "role_deleted", "roles_reordered",
    "member_roles_changed", "post_removed", "report_dismissed",
]


class ReportCreate(BaseModel):
    category: ReportCategory
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=240)] = ""


class ReportDecision(BaseModel):
    action: Literal["dismiss", "remove"]


class ReportView(BaseModel):
    id: int
    post_id: int
    author: str
    reporter: str
    post_text: str | None
    is_reply: bool
    category: ReportCategory
    note: str
    status: ReportStatus
    created_at: AwareDatetime
    resolved_at: AwareDatetime | None
    can_dismiss: bool
    can_remove: bool


class AuditView(BaseModel):
    id: int
    actor: str
    action: AuditAction
    target: str
    detail: str
    created_at: AwareDatetime


class DailyActivity(BaseModel):
    date: date
    registrations: int = 0
    posts: int = 0
    replies: int = 0
    removals: int = 0


class CommunityTotals(BaseModel):
    members: int
    posts: int
    replies: int
    likes: int


class PopularPost(BaseModel):
    id: int
    author: str
    text: str
    likes: int


class AdminOverview(BaseModel):
    totals: CommunityTotals
    activity: list[DailyActivity]
    popular_posts: list[PopularPost]
    active_authors: int


class VisitorAccountView(BaseModel):
    username: str
    display_name: str
    first_seen: AwareDatetime
    last_seen: AwareDatetime
    requests: int
    sign_ins: int


class VisitorView(BaseModel):
    id: int
    address: str
    ip_version: int
    globally_routable: bool
    first_seen: AwareDatetime
    last_seen: AwareDatetime
    requests: int
    guest_requests: int
    last_request: dict[str, str]
    accounts: list[VisitorAccountView]
