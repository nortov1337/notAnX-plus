from typing import Annotated

from fastapi import APIRouter, Query, Request, Response

from .account_deletion import delete_account
from .auth import COOKIE, Accounts
from .dependencies import Db, SignedIn, Viewer
from .follows import Follows
from .friends import Friendships
from .models import User
from .permissions import ADMIN_PERMISSIONS, Access
from .profile_images import ProfileImages
from .schemas import (
    AccountExport, AccountView, Id, Page, PasswordConfirmation, PasswordEdit, PrivacyEdit, ProfileEdit, ProfileView,
    SessionId, SessionView, SignIn, SignUp, UsernameEdit, UserView,
)


router = APIRouter()


def account_view(access: Access, db: Db):
    return AccountView(
        **UserView.from_user(access.user).model_dump(),
        permissions=sorted(access.permissions),
        can_access_admin=bool(access.permissions & ADMIN_PERMISSIONS),
        dm_privacy=access.user.dm_privacy,
        friend_request_privacy=access.user.friend_request_privacy,
        friend_requests=Friendships(db).incoming_count(access.user.id),
    )


def open_session(user: User, db: Db, request: Request, response: Response):
    request.state.opened_session_hash = Accounts(db).start_session(
        user,
        request.cookies.get(COOKIE),
        response,
        secure=request.app.state.settings.secure_cookie,
        user_agent=request.headers.get("user-agent", ""),
    )


def clear_session_cookie(request: Request, response: Response):
    response.delete_cookie(COOKIE, samesite="strict", secure=request.app.state.settings.secure_cookie)


@router.post("/auth/register", status_code=201)
def register(details: SignUp, db: Db, request: Request, response: Response) -> AccountView:
    user = Accounts(db).create(details)
    open_session(user, db, request, response)
    return account_view(Access(db, user), db)


@router.post("/auth/login")
def login(details: SignIn, db: Db, request: Request, response: Response) -> AccountView:
    user = Accounts(db).authenticate(details)
    open_session(user, db, request, response)
    return account_view(Access(db, user), db)


@router.post("/auth/logout", status_code=204)
def logout(db: Db, request: Request, response: Response):
    Accounts(db).end_session(request.cookies.get(COOKIE))
    clear_session_cookie(request, response)


@router.get("/me")
def me(db: Db, access: SignedIn) -> AccountView:
    return account_view(access, db)


@router.patch("/me")
def edit_profile(details: ProfileEdit, db: Db, access: SignedIn) -> AccountView:
    access.user.display_name = details.display_name
    access.user.bio = details.bio
    return account_view(access, db)


@router.put("/me/avatar")
async def edit_avatar(request: Request, db: Db, access: SignedIn) -> AccountView:
    await ProfileImages(db).save(request, access.user, "avatar")
    return account_view(access, db)


@router.put("/me/banner")
async def edit_banner(request: Request, db: Db, access: SignedIn) -> AccountView:
    await ProfileImages(db).save(request, access.user, "banner")
    return account_view(access, db)


@router.get("/users/{user_id}/avatar")
def avatar(user_id: Id, db: Db) -> Response:
    content, media_type = ProfileImages(db).read(user_id, "avatar")
    return Response(content, media_type=media_type, headers={"Cache-Control": "public, max-age=86400"})


@router.get("/users/{user_id}/banner")
def banner(user_id: Id, db: Db) -> Response:
    content, media_type = ProfileImages(db).read(user_id, "banner")
    return Response(content, media_type=media_type, headers={"Cache-Control": "public, max-age=86400"})


@router.delete("/me", status_code=204)
def remove_account(details: PasswordConfirmation, db: Db, access: SignedIn, request: Request, response: Response):
    delete_account(db, access.user, details.current_password)
    clear_session_cookie(request, response)


@router.patch("/me/username")
def edit_username(details: UsernameEdit, db: Db, access: SignedIn) -> AccountView:
    Accounts(db).change_username(access.user, details.username, details.current_password)
    return account_view(access, db)


@router.put("/me/password", status_code=204)
def edit_password(details: PasswordEdit, db: Db, access: SignedIn, request: Request, response: Response):
    Accounts(db).change_password(access.user, details)
    open_session(access.user, db, request, response)


@router.get("/me/sessions")
def sessions(db: Db, access: SignedIn, request: Request) -> list[SessionView]:
    return Accounts(db).sessions(access.user, request.cookies[COOKIE])


@router.delete("/me/sessions", status_code=204)
def revoke_other_sessions(db: Db, access: SignedIn, request: Request):
    Accounts(db).revoke_other_sessions(access.user, request.cookies[COOKIE])


@router.delete("/me/sessions/all", status_code=204)
def revoke_all_sessions(db: Db, access: SignedIn, request: Request, response: Response):
    Accounts(db).revoke_all_sessions(access.user)
    clear_session_cookie(request, response)


@router.delete("/me/sessions/{session_id}", status_code=204)
def revoke_session(session_id: SessionId, db: Db, access: SignedIn, request: Request):
    Accounts(db).revoke_session(access.user, request.cookies[COOKIE], session_id)


@router.get("/me/export")
def export_account(db: Db, access: SignedIn, response: Response) -> AccountExport:
    response.headers["Content-Disposition"] = 'attachment; filename="notanx-account.json"'
    return Accounts(db).export(access.user)


@router.get("/users")
def list_users(
    db: Db,
    q: Annotated[str, Query(max_length=25)] = "",
    before: Id | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> Page[UserView]:
    rows = Accounts(db).search(q, before, limit + 1)
    return Page[UserView](
        items=[UserView.from_user(row) for row in rows[:limit]],
        next_cursor=rows[limit - 1].id if len(rows) > limit else None,
    )


@router.get("/users/{username}")
def profile(username: str, db: Db, access: Viewer) -> ProfileView:
    return Follows(db, access).profile(username)


@router.put("/users/{username}/follow")
def follow(username: str, db: Db, access: SignedIn) -> ProfileView:
    return Follows(db, access).set(username, True)


@router.delete("/users/{username}/follow")
def unfollow(username: str, db: Db, access: SignedIn) -> ProfileView:
    return Follows(db, access).set(username, False)


@router.patch("/me/privacy")
def edit_privacy(details: PrivacyEdit, db: Db, access: SignedIn) -> AccountView:
    access.user.dm_privacy = details.dm_privacy
    access.user.friend_request_privacy = details.friend_request_privacy
    return account_view(access, db)


@router.get("/me/friend-requests")
def friend_requests(db: Db, access: SignedIn) -> list[UserView]:
    return [UserView.from_user(user) for user in Friendships(db, access).incoming(access.user)]


@router.put("/users/{username}/friend")
def add_friend(username: str, db: Db, access: SignedIn) -> ProfileView:
    Friendships(db, access).set(username, True)
    return Follows(db, access).profile(username)


@router.delete("/users/{username}/friend")
def remove_friend(username: str, db: Db, access: SignedIn) -> ProfileView:
    Friendships(db, access).set(username, False)
    return Follows(db, access).profile(username)
