from datetime import UTC

from fastapi import HTTPException
from sqlalchemy import exists, func, literal, select
from sqlalchemy.orm import Session, aliased, selectinload

from .models import Like, Post, utcnow
from .permissions import Access
from .schemas import Page, PostCreate, PostView, UserView


class Posts:
    def __init__(self, db: Session, access: Access):
        self.db = db
        self.access = access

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
        return select(Post, likes, replies, liked).options(selectinload(Post.author))

    def _can_delete(self, post: Post):
        user = self.access.user
        return user is not None and (
            user.id == post.author_id or self.access.can_act_on(post.author, "moderate_posts")
        )

    def _view(self, post: Post, likes: int, replies: int, liked: bool):
        deleted = post.deleted_at is not None
        return PostView(
            id=post.id,
            author=UserView.from_user(post.author),
            text=None if deleted else post.text,
            parent_id=post.parent_id,
            created_at=post.created_at.replace(tzinfo=UTC),
            likes=0 if deleted else likes,
            replies=replies,
            liked=liked and not deleted,
            can_delete=not deleted and self._can_delete(post),
        )

    def page(self, before: int | None, limit: int, *, parent_id=None, author_id=None, moderation=False):
        statement = self._rows()
        if not moderation:
            statement = statement.where(Post.parent_id == parent_id)
        if parent_id is None:
            statement = statement.where(Post.deleted_at.is_(None))
        if author_id is not None:
            statement = statement.where(Post.author_id == author_id)
        if before is not None:
            statement = statement.where(Post.id < before)
        rows = self.db.execute(statement.order_by(Post.id.desc()).limit(limit + 1)).all()
        return Page[PostView](
            items=[self._view(*row) for row in rows[:limit]],
            next_cursor=rows[limit - 1][0].id if len(rows) > limit else None,
        )

    def existing(self, post_id: int, *, allow_deleted=False):
        post = self.db.get(Post, post_id)
        if post is None or (post.deleted_at is not None and not allow_deleted):
            raise HTTPException(404, "Публикация не найдена.")
        return post

    def view(self, post_id: int):
        row = self.db.execute(self._rows().where(Post.id == post_id)).one_or_none()
        if row is None:
            raise HTTPException(404, "Публикация не найдена.")
        return self._view(*row)

    def create(self, details: PostCreate):
        self.access.require("publish" if details.parent_id is None else "reply")
        if details.parent_id is not None:
            self.existing(details.parent_id)
        post = Post(
            author=self.access.user,
            parent_id=details.parent_id,
            text=details.text,
        )
        self.db.add(post)
        self.db.flush()
        return self.view(post.id)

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

    def remove(self, post_id: int):
        post = self.existing(post_id, allow_deleted=True)
        if not self._can_delete(post):
            raise HTTPException(403, "Вы не можете удалить эту публикацию.")
        if post.deleted_at is None:
            post.deleted_at = utcnow()
            post.text = ""
