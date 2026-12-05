from fastapi import HTTPException
from sqlalchemy import delete, exists, select, update
from sqlalchemy.orm import Session, aliased

from .auth import Accounts
from .models import OWNER_ROLE_KEY, Post, PostReport, Role, User


def delete_account(db: Session, user: User, password: str):
    Accounts.confirm_password(user, password)
    if user.is_owner and not db.scalar(select(exists().where(
        User.id != user.id, User.roles.any(Role.name_key == OWNER_ROLE_KEY),
    ))):
        raise HTTPException(409, "Grant the Owner role to another account before deleting this one.")

    owned_posts = select(Post.id).where(Post.author_id == user.id)
    owned_parent = aliased(Post)
    # Start at the top of each chain of owned posts and carry its surviving parent down.
    removed = select(Post.id, Post.parent_id.label("surviving_parent")).where(
        Post.author_id == user.id,
        ~exists().where(owned_parent.id == Post.parent_id, owned_parent.author_id == user.id),
    ).cte(recursive=True)
    removed = removed.union_all(
        select(Post.id, removed.c.surviving_parent)
        .join(removed, Post.parent_id == removed.c.id)
        .where(Post.author_id == user.id)
    )
    db.execute(
        update(Post).where(Post.author_id != user.id, Post.parent_id.in_(owned_posts))
        .values(parent_id=select(removed.c.surviving_parent).where(removed.c.id == Post.parent_id)
                .correlate(Post).scalar_subquery())
        .execution_options(synchronize_session=False)
    )
    db.execute(delete(PostReport).where(
        (PostReport.reporter_id == user.id) | PostReport.post_id.in_(owned_posts),
    ))
    db.execute(delete(Post).where(Post.author_id == user.id))
    db.delete(user)
