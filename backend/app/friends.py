from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .auth import Accounts
from .models import FriendRequest, Friendship, User, utcnow
from .permissions import Access
from .schemas import FriendState


class Friendships:
    def __init__(self, db: Session, access: Access | None = None):
        self.db = db
        self.access = access

    @staticmethod
    def _pair(first: int, second: int):
        return (first, second) if first < second else (second, first)

    def are_friends(self, first: int, second: int):
        return self.db.get(Friendship, self._pair(first, second)) is not None

    def _friend_ids(self, user_id: int):
        return select(Friendship.user_b_id).where(Friendship.user_a_id == user_id).union(
            select(Friendship.user_a_id).where(Friendship.user_b_id == user_id),
        )

    def count(self, user_id: int):
        return self.db.scalar(
            select(func.count()).select_from(self._friend_ids(user_id).subquery())
        )

    def _friend_set(self, user_id: int):
        return {row[0] for row in self.db.execute(self._friend_ids(user_id))}

    def share_a_friend(self, first: int, second: int):
        return bool(self._friend_set(first) & self._friend_set(second))

    def permits(self, viewer: User | None, target: User, setting: str):
        if viewer is None or viewer.id == target.id:
            return False
        if setting == "everyone":
            return True
        if setting == "nobody":
            return False
        return self.are_friends(viewer.id, target.id) or self.share_a_friend(viewer.id, target.id)

    def can_message(self, viewer: User | None, target: User):
        return self.permits(viewer, target, target.dm_privacy)

    def can_request(self, viewer: User | None, target: User):
        return self.state(viewer, target) == "none" and self.permits(viewer, target, target.friend_request_privacy)

    def state(self, viewer: User | None, target: User) -> FriendState:
        if viewer is None or viewer.id == target.id:
            return "none"
        if self.are_friends(viewer.id, target.id):
            return "friends"
        if self.db.get(FriendRequest, (viewer.id, target.id)) is not None:
            return "outgoing"
        if self.db.get(FriendRequest, (target.id, viewer.id)) is not None:
            return "incoming"
        return "none"

    def incoming_count(self, user_id: int):
        return self.db.scalar(
            select(func.count()).where(FriendRequest.addressee_id == user_id)
        )

    def incoming(self, user: User):
        return list(self.db.scalars(
            select(User)
            .join(FriendRequest, FriendRequest.requester_id == User.id)
            .where(FriendRequest.addressee_id == user.id)
            .order_by(FriendRequest.created_at.desc(), User.username)
        ))

    def set(self, username: str, wanted: bool):
        target = Accounts(self.db).public_profile(username)
        if target is None:
            raise HTTPException(404, "User not found.")
        viewer = self.access.user
        if target.id == viewer.id:
            raise HTTPException(422, "You cannot add yourself as a friend.")

        state = self.state(viewer, target)
        if wanted:
            if state == "incoming":
                self.db.delete(self.db.get(FriendRequest, (target.id, viewer.id)))
                self.db.add(Friendship(
                    user_a_id=self._pair(viewer.id, target.id)[0],
                    user_b_id=self._pair(viewer.id, target.id)[1],
                    created_at=utcnow(),
                ))
            elif state == "none":
                if not self.permits(viewer, target, target.friend_request_privacy):
                    raise HTTPException(403, "This member does not accept friend requests from you.")
                self.db.add(FriendRequest(requester_id=viewer.id, addressee_id=target.id))
        else:
            if state == "friends":
                self.db.delete(self.db.get(Friendship, self._pair(viewer.id, target.id)))
            elif state == "outgoing":
                self.db.delete(self.db.get(FriendRequest, (viewer.id, target.id)))
            elif state == "incoming":
                self.db.delete(self.db.get(FriendRequest, (target.id, viewer.id)))
        return target
