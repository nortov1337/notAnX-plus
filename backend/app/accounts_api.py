from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import select

from .auth import COOKIE, Accounts
from .dependencies import Db, SignedIn
from .models import User
from .permissions import ADMIN_PERMISSIONS, Access
from .schemas import AccountView, Id, Page, ProfileEdit, SignIn, SignUp, UserView


router = APIRouter()


def account_view(access: Access):
    return AccountView(
        **UserView.from_user(access.user).model_dump(),
        permissions=sorted(access.permissions),
        can_access_admin=bool(access.permissions & ADMIN_PERMISSIONS),
    )


def open_session(user: User, db: Db, request: Request, response: Response):
    Accounts(db).start_session(
        user,
        request.cookies.get(COOKIE),
        response,
        secure=request.app.state.settings.secure_cookie,
    )
    return account_view(Access(db, user))


@router.post("/auth/register", status_code=201)
def register(details: SignUp, db: Db, request: Request, response: Response) -> AccountView:
    user = Accounts(db).create(details)
    return open_session(user, db, request, response)


@router.post("/auth/login")
def login(details: SignIn, db: Db, request: Request, response: Response) -> AccountView:
    user = Accounts(db).authenticate(details)
    return open_session(user, db, request, response)


@router.post("/auth/logout", status_code=204)
def logout(db: Db, request: Request, response: Response):
    Accounts(db).end_session(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE, samesite="strict", secure=request.app.state.settings.secure_cookie)


@router.get("/me")
def me(access: SignedIn) -> AccountView:
    return account_view(access)


@router.patch("/me")
def edit_profile(details: ProfileEdit, access: SignedIn) -> AccountView:
    access.user.display_name = details.display_name
    access.user.bio = details.bio
    return account_view(access)


@router.get("/users")
def list_users(
    db: Db,
    q: Annotated[str, Query(max_length=24)] = "",
    before: Id | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> Page[UserView]:
    statement = select(User)
    query = q.strip().lstrip("@").lower()
    if query:
        statement = statement.where(User.username.contains(query, autoescape=True))
    if before is not None:
        statement = statement.where(User.id < before)
    rows = db.scalars(statement.order_by(User.id.desc()).limit(limit + 1)).all()
    return Page[UserView](
        items=[UserView.from_user(row) for row in rows[:limit]],
        next_cursor=rows[limit - 1].id if len(rows) > limit else None,
    )


@router.get("/users/{username}")
def profile(username: str, db: Db) -> UserView:
    user = Accounts(db).by_name(username)
    if user is None:
        raise HTTPException(404, "Пользователь не найден.")
    return UserView.from_user(user)
