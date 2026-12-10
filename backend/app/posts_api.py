from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import ValidationError
from starlette.datastructures import UploadFile

from .admin_schemas import PostKind, ReportCreate
from .auth import Accounts
from .dependencies import Db, SignedIn, Viewer
from .models import ReplyAttachment, User
from .posts import MAX_ATTACHMENT_BYTES, MAX_REPLY_ATTACHMENTS, Posts
from .reports import Reports
from .schemas import Id, Page, PostCreate, PostView


router = APIRouter(tags=["posts"])
Limit = Annotated[int, Query(ge=1, le=50)]


@router.get("/posts")
def timeline(
    db: Db,
    access: Viewer,
    before: Id | None = None,
    limit: Limit = 20,
    q: Annotated[str, Query(max_length=280)] = "",
    feed: Literal["all", "following"] = "all",
) -> Page[PostView]:
    if feed == "following" and access.user is None:
        raise HTTPException(401, "Sign in to see posts from people you follow.")
    return Posts(db, access).page(
        before, limit, search=q.strip().casefold(),
        following_id=access.user.id if feed == "following" else None,
    )


@router.get("/bookmarks")
def bookmarks(db: Db, access: SignedIn, before: Id | None = None, limit: Limit = 20) -> Page[PostView]:
    return Posts(db, access).page(before, limit, bookmarks=True)


@router.put("/posts/{post_id}/bookmark", status_code=204)
def save_post(post_id: Id, db: Db, access: SignedIn):
    Posts(db, access).set_bookmark(post_id, True)


@router.delete("/posts/{post_id}/bookmark", status_code=204)
def unsave_post(post_id: Id, db: Db, access: SignedIn):
    Posts(db, access).set_bookmark(post_id, False)


def profile_user(username: str, db: Db) -> User:
    user = Accounts(db).public_profile(username)
    if user is None:
        raise HTTPException(404, "User not found.")
    return user


@router.get("/users/{username}/posts")
def profile_posts(
    username: str, db: Db, access: Viewer, before: Id | None = None, limit: Limit = 20
) -> Page[PostView]:
    return Posts(db, access).page(before, limit, author_id=profile_user(username, db).id)


@router.get("/users/{username}/replies")
def profile_replies(
    username: str, db: Db, access: Viewer, before: Id | None = None, limit: Limit = 20
) -> Page[PostView]:
    return Posts(db, access).page(
        before, limit, author_id=profile_user(username, db).id, kind="replies",
    )


@router.get("/users/{username}/likes")
def profile_likes(
    username: str, db: Db, access: Viewer, before: Id | None = None, limit: Limit = 20
) -> Page[PostView]:
    return Posts(db, access).page(before, limit, liked_by=profile_user(username, db).id)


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


async def reply_upload(post_id: Id, request: Request):
    max_body = MAX_REPLY_ATTACHMENTS * MAX_ATTACHMENT_BYTES + 16 * 1024
    content_length = request.headers.get("content-length", "")
    if not content_length.isascii() or not content_length.isdecimal():
        raise HTTPException(411, "Content-Length is required for file uploads.")
    if len(content_length) > 10 or int(content_length) > max_body:
        raise HTTPException(413, "Each attachment can be up to 5 MB.")
    async with request.form(max_files=MAX_REPLY_ATTACHMENTS, max_fields=1, max_part_size=4096) as form:
        try:
            details = PostCreate(text=form.get("text"), parent_id=post_id)
        except ValidationError:
            raise HTTPException(422, "Write a reply of up to 280 characters.") from None
        attachments = []
        for field, upload in form.multi_items():
            if field == "text":
                continue
            if field != "attachments" or not isinstance(upload, UploadFile) or not upload.filename:
                raise HTTPException(422, "Invalid attachment.")
            if upload.size is not None and upload.size > MAX_ATTACHMENT_BYTES:
                raise HTTPException(413, "Each attachment can be up to 5 MB.")
            name = upload.filename.replace("\\", "/").rsplit("/", 1)[-1].strip()[:255] or "attachment"
            attachments.append(ReplyAttachment(name=name, content=await upload.read()))
        return details, attachments


@router.post("/posts/{post_id}/replies", status_code=201)
def create_reply(
    upload: Annotated[tuple[PostCreate, list[ReplyAttachment]], Depends(reply_upload)], db: Db, access: SignedIn,
) -> PostView:
    details, attachments = upload
    return Posts(db, access).create(details, attachments)


@router.get("/posts/{post_id}/attachments/{attachment_id}")
def download_attachment(post_id: Id, attachment_id: Id, db: Db, access: Viewer):
    file = Posts(db, access).attachment(post_id, attachment_id)
    return Response(file.content, media_type="application/octet-stream", headers={
        "Content-Disposition": "attachment; filename*=UTF-8''" + quote(file.name, safe=""),
        "X-Content-Type-Options": "nosniff",
    })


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
