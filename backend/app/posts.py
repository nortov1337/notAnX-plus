from datetime import UTC

from fastapi import HTTPException
from sqlalchemy import delete, exists, func, literal, select, update
from sqlalchemy.orm import Session, aliased, selectinload

from .admin_schemas import PostKind
from .audit import record_admin_event
from .models import Bookmark, Follow, Like, Post, PostReport, ReplyAttachment, User, utcnow
from .permissions import Access
from .schemas import AttachmentView, Page, PostCreate, PostSummary, PostView, UserView


MAX_REPLY_DEPTH = 5
MAX_REPLY_ATTACHMENTS = 2
MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024


class Posts:
    def __init__(self, db: Session, access: Access):
        self.db = db
        self.access = access

    @staticmethod
    def _reply_limit_reached():
        ancestor = aliased(Post)
        ancestors = select(ancestor.id).where(ancestor.id == Post.parent_id).correlate(Post)
        for _ in range(1, MAX_REPLY_DEPTH):
            parent = aliased(Post)
            ancestors = ancestors.join(parent, parent.id == ancestor.parent_id)
            ancestor = parent
        return ancestors.exists()

    def _rows(self):
        reply = aliased(Post)
        likes = select(func.count()).where(Like.post_id == Post.id).scalar_subquery()
        replies = select(func.count()).where(reply.parent_id == Post.id).scalar_subquery()
        user = self.access.user
        liked = (
            exists().where(Like.post_id == Post.id, Like.user_id == user.id)
            if user
            else literal(False)
        )
        saved = (
            exists().where(Bookmark.post_id == Post.id, Bookmark.user_id == user.id)
            if user
            else literal(False)
        )
        return select(Post, likes, replies, liked, self._reply_limit_reached(), saved).options(
            selectinload(Post.author), selectinload(Post.attachments),
        )

    def _can_delete(self, post: Post):
        user = self.access.user
        return user is not None and (
            user.id == post.author_id or self.access.can_act_on(post.author, "moderate_posts")
        )

    def _view(self, post: Post, likes: int, replies: int, liked: bool, reply_limit_reached: bool,
              saved: bool, *, top_reply: PostSummary | None = None):
        deleted = post.deleted_at is not None
        return PostView(
            id=post.id,
            author=UserView.from_user(post.author),
            text=None if deleted else post.text,
            parent_id=post.parent_id,
            created_at=post.created_at.replace(tzinfo=UTC),
            likes=0 if deleted else likes,
            replies=replies,
            reply_limit_reached=reply_limit_reached,
            liked=liked and not deleted,
            saved=saved and not deleted,
            can_delete=not deleted and self._can_delete(post),
            attachments=[] if deleted else [
                AttachmentView(id=file.id, name=file.name) for file in post.attachments
            ],
            top_reply=top_reply,
        )

    def _top_replies(self, parent_ids: list[int]) -> dict[int, PostSummary]:
        if not parent_ids:
            return {}
        likes = select(func.count()).where(Like.post_id == Post.id).scalar_subquery()
        ranked = select(
            Post.id,
            func.row_number().over(
                partition_by=Post.parent_id,
                order_by=(likes.desc(), Post.created_at, Post.id),
            ).label("rank"),
        ).where(Post.parent_id.in_(parent_ids), Post.deleted_at.is_(None)).subquery()
        rows = self.db.execute(self._rows().join(ranked, ranked.c.id == Post.id).where(ranked.c.rank == 1))
        return {
            row[0].parent_id: PostSummary(**self._view(*row).model_dump(exclude={"top_reply"}))
            for row in rows
        }

    def page(
        self, before: int | None, limit: int, *, parent_id=None, author_id=None, moderation=False,
        search="", kind: PostKind = "all", author="", liked_by: int | None = None,
        following_id: int | None = None, bookmarks: bool = False,
    ):
        statement = self._rows()
        if bookmarks:
            statement = statement.where(
                Post.id.in_(select(Bookmark.post_id).where(Bookmark.user_id == self.access.user.id))
            )
        elif liked_by is not None:
            statement = statement.where(
                Post.id.in_(select(Like.post_id).where(Like.user_id == liked_by))
            )
        elif not moderation:
            statement = statement.where(
                Post.parent_id.is_not(None) if kind == "replies" else Post.parent_id == parent_id
            )
        if following_id is not None:
            statement = statement.where(
                Post.author_id.in_(select(Follow.followed_id).where(Follow.follower_id == following_id))
            )
        if kind == "posts":
            statement = statement.where(Post.parent_id.is_(None))
        elif kind == "replies":
            statement = statement.where(Post.parent_id.is_not(None))
        if parent_id is None:
            statement = statement.where(Post.deleted_at.is_(None))
        if author_id is not None:
            statement = statement.where(Post.author_id == author_id)
        if author:
            statement = statement.where(Post.author.has(User.username.contains(author, autoescape=True)))
        if search:
            statement = statement.where(func.instr(func.casefold(Post.text), search) > 0)
        if before is not None:
            statement = statement.where(Post.id < before)
        rows = self.db.execute(statement.order_by(Post.id.desc()).limit(limit + 1)).all()
        top_replies = {} if moderation else self._top_replies([row[0].id for row in rows[:limit] if row[2]])
        return Page[PostView](
            items=[self._view(*row, top_reply=top_replies.get(row[0].id)) for row in rows[:limit]],
            next_cursor=rows[limit - 1][0].id if len(rows) > limit else None,
        )

    def existing(self, post_id: int, *, allow_deleted=False):
        post = self.db.get(Post, post_id)
        if post is None or (post.deleted_at is not None and not allow_deleted):
            raise HTTPException(404, "Post not found.")
        return post

    def view(self, post_id: int):
        row = self.db.execute(self._rows().where(Post.id == post_id)).one_or_none()
        if row is None:
            raise HTTPException(404, "Post not found.")
        top_reply = self._top_replies([post_id]).get(post_id) if row[2] else None
        return self._view(*row, top_reply=top_reply)

    def create(self, details: PostCreate, attachments: list[ReplyAttachment] | None = None):
        self.access.require("publish" if details.parent_id is None else "reply")
        if details.parent_id is not None:
            self.existing(details.parent_id)
            at_limit = select(self._reply_limit_reached()).where(Post.id == details.parent_id)
            if self.db.scalar(at_limit):
                raise HTTPException(422, f"Replies can be nested up to {MAX_REPLY_DEPTH} levels.")
        post = Post(
            author=self.access.user,
            parent_id=details.parent_id,
            text=details.text,
        )
        if attachments:
            post.attachments = attachments
        self.db.add(post)
        self.db.flush()
        return self.view(post.id)

    def attachment(self, post_id: int, attachment_id: int):
        self.existing(post_id)
        attachment = self.db.scalar(select(ReplyAttachment).where(
            ReplyAttachment.post_id == post_id, ReplyAttachment.id == attachment_id,
        ))
        if attachment is None:
            raise HTTPException(404, "Attachment not found.")
        return attachment

    def set_like(self, post_id: int, wanted: bool):
        self.access.require("like")
        self.existing(post_id)
        user_id = self.access.user.id
        existing_like = self.db.get(Like, (post_id, user_id))
        if wanted and existing_like is None:
            self.db.add(Like(post_id=post_id, user_id=user_id))
        elif not wanted and existing_like is not None:
            self.db.delete(existing_like)
        return self.view(post_id)

    def set_bookmark(self, post_id: int, wanted: bool):
        if wanted:
            self.existing(post_id)
        user_id = self.access.user.id
        bookmark = self.db.get(Bookmark, (user_id, post_id))
        if wanted and bookmark is None:
            self.db.add(Bookmark(user_id=user_id, post_id=post_id))
        elif not wanted and bookmark is not None:
            self.db.delete(bookmark)

    def remove(self, post_id: int):
        post = self.existing(post_id, allow_deleted=True)
        if not self._can_delete(post):
            raise HTTPException(403, "You cannot delete this post.")
        if post.deleted_at is None:
            removed_at = utcnow()
            post.deleted_at = removed_at
            post.text = ""
            self.db.execute(delete(ReplyAttachment).where(ReplyAttachment.post_id == post.id))
            self.db.execute(delete(Bookmark).where(Bookmark.post_id == post.id))
            self.db.execute(
                update(PostReport).where(PostReport.post_id == post.id, PostReport.status == "open")
                .values(status="removed", resolved_at=removed_at)
            )
            if self.access.user.id != post.author_id:
                kind = "Reply" if post.parent_id is not None else "Post"
                record_admin_event(
                    self.db, self.access.user, "post_removed", f"{kind} #{post.id}", f"Author @{post.author.username}",
                )
