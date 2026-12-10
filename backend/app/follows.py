from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .auth import Accounts
from .models import Follow, User
from .permissions import Access
from .schemas import ProfileView, UserView


class Follows:
    def __init__(self, db: Session, access: Access):
        self.db = db
        self.access = access

    def _counts(self, user: User):
        followers = self.db.scalar(
            select(func.count()).where(Follow.followed_id == user.id)
        )
        following = self.db.scalar(
            select(func.count()).where(Follow.follower_id == user.id)
        )
        viewer = self.access.user
        is_following = viewer is not None and self.db.get(Follow, (viewer.id, user.id)) is not None
        return followers, following, is_following

    def _view(self, user: User):
        followers, following, is_following = self._counts(user)
        return ProfileView(
            **UserView.from_user(user).model_dump(),
            followers=followers,
            following=following,
            is_following=is_following,
        )

    def profile(self, username: str):
        user = Accounts(self.db).public_profile(username)
        if user is None:
            raise HTTPException(404, "User not found.")
        return self._view(user)

    def set(self, username: str, wanted: bool):
        target = Accounts(self.db).public_profile(username)
        if target is None:
            raise HTTPException(404, "User not found.")
        follower = self.access.user
        if target.id == follower.id:
            raise HTTPException(422, "You cannot follow yourself.")
        existing = self.db.get(Follow, (follower.id, target.id))
        if wanted and existing is None:
            self.db.add(Follow(follower_id=follower.id, followed_id=target.id))
        elif not wanted and existing is not None:
            self.db.delete(existing)
        return self._view(target)
