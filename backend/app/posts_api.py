from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from .admin_schemas import PostKind, ReportCreate
from .auth import Accounts
from .dependencies import Db, SignedIn, Viewer
from .posts import Posts
from .reports import Reports
from .schemas import Id, Page, PostCreate, PostView


router = APIRouter(tags=["posts"])
Limit = Annotated[int, Query(ge=1, le=50)]


@router.get("/posts")
def feed(
    db: Db,
    access: Viewer,
    before: Id | None = None,
    limit: Limit = 20,
    q: Annotated[str, Query(max_length=280)] = "",
) -> Page[PostView]:
    return Posts(db, access).page(before, limit, search=q.strip().casefold())


@router.get("/users/{username}/posts")
def profile_posts(
    username: str, db: Db, access: Viewer, before: Id | None = None, limit: Limit = 20
) -> Page[PostView]:
    user = Accounts(db).public_profile(username)
    if user is None:
        raise HTTPException(404, "User not found.")
    return Posts(db, access).page(before, limit, author_id=user.id)


@router.get("/posts/{post_id}")
def post(post_id: Id, db: Db, access: Viewer) -> PostView:
    return Posts(db, access).view(post_id)


@router.get("/posts/{post_id}/replies")
def replies(
    post_id: Id, db: Db, access: Viewer, before: Id | None = None, limit: Limit = 20
) -> Page[PostView]:
    posts = Posts(db, access)
    posts.existing(post_id, allow_deleted=True)
    return posts.page(before, limit, parent_id=post_id)


@router.post("/posts", status_code=201)
def create_post(details: PostCreate, db: Db, access: SignedIn) -> PostView:
    return Posts(db, access).create(details)


@router.put("/posts/{post_id}/like")
def like(post_id: Id, db: Db, access: SignedIn) -> PostView:
    return Posts(db, access).set_like(post_id, True)


@router.delete("/posts/{post_id}/like")
def unlike(post_id: Id, db: Db, access: SignedIn) -> PostView:
    return Posts(db, access).set_like(post_id, False)


@router.delete("/posts/{post_id}", status_code=204)
def delete_post(post_id: Id, db: Db, access: SignedIn):
    Posts(db, access).remove(post_id)


@router.post("/posts/{post_id}/reports", status_code=204)
def report_post(post_id: Id, details: ReportCreate, db: Db, access: SignedIn):
    Reports(db, access).submit(post_id, details)


@router.get("/admin/posts")
def moderate_posts(
    db: Db, access: SignedIn, before: Id | None = None, limit: Limit = 20,
    q: Annotated[str, Query(max_length=280)] = "", kind: PostKind = "all",
    author: Annotated[str, Query(max_length=25)] = "",
) -> Page[PostView]:
    access.require("moderate_posts")
    return Posts(db, access).page(
        before, limit, moderation=True, search=q.strip().casefold(),
        kind=kind, author=author.strip().removeprefix("@").lower(),
    )
