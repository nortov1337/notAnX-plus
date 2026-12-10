from datetime import UTC

from fastapi import HTTPException
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from .auth import Accounts
from .friends import Friendships
from .models import Conversation, Message, User, utcnow
from .permissions import Access
from .schemas import ConversationSummary, ConversationView, MessageView, UserView


MESSAGE_PAGE_SIZE = 50


class Messages:
    def __init__(self, db: Session, access: Access):
        self.db = db
        self.access = access

    @staticmethod
    def _pair(first: int, second: int):
        return (first, second) if first < second else (second, first)

    def _target(self, username: str):
        target = Accounts(self.db).public_profile(username)
        if target is None:
            raise HTTPException(404, "User not found.")
        return target

    def _conversation(self, first: int, second: int):
        user_a_id, user_b_id = self._pair(first, second)
        return self.db.scalar(select(Conversation).where(
            Conversation.user_a_id == user_a_id, Conversation.user_b_id == user_b_id,
        ))

    def _can_send(self, target: User):
        return Friendships(self.db).can_message(self.access.user, target)

    def _message(self, message: Message, viewer_id: int):
        return MessageView(
            id=message.id,
            text=message.text,
            created_at=message.created_at.replace(tzinfo=UTC),
            mine=message.sender_id == viewer_id,
        )

    def summaries(self):
        viewer = self.access.user
        conversations = self.db.scalars(
            select(Conversation)
            .where(or_(Conversation.user_a_id == viewer.id, Conversation.user_b_id == viewer.id))
            .order_by(Conversation.last_message_at.desc(), Conversation.id.desc())
        ).all()
        summaries = []
        for conversation in conversations:
            other = conversation.user_b if conversation.user_a_id == viewer.id else conversation.user_a
            last = self.db.scalar(
                select(Message).where(Message.conversation_id == conversation.id)
                .order_by(Message.id.desc()).limit(1)
            )
            if last is None:
                continue
            unread = self.db.scalar(select(func.count()).where(
                Message.conversation_id == conversation.id,
                Message.sender_id != viewer.id,
                Message.read_at.is_(None),
            ))
            summaries.append(ConversationSummary(
                user=UserView.from_user(other),
                last_message=last.text,
                last_message_at=last.created_at.replace(tzinfo=UTC),
                last_from_me=last.sender_id == viewer.id,
                unread=unread,
            ))
        return summaries

    def thread(self, username: str, *, before: int | None = None, after: int | None = None):
        viewer = self.access.user
        target = self._target(username)
        if target.id == viewer.id:
            raise HTTPException(422, "You cannot send messages to yourself.")
        conversation = self._conversation(viewer.id, target.id)
        messages = []
        if conversation is not None:
            statement = select(Message).where(Message.conversation_id == conversation.id)
            if before is not None:
                statement = statement.where(Message.id < before)
            if after is not None:
                statement = statement.where(Message.id > after)
            order = Message.id if after is not None else Message.id.desc()
            messages = list(self.db.scalars(statement.order_by(order).limit(MESSAGE_PAGE_SIZE + 1)))
        page = messages[:MESSAGE_PAGE_SIZE]
        if after is None:
            page.reverse()
        return ConversationView(
            user=UserView.from_user(target),
            messages=[self._message(message, viewer.id) for message in page],
            can_send=self._can_send(target),
            has_more=len(messages) > MESSAGE_PAGE_SIZE,
        )

    def send(self, username: str, text: str):
        viewer = self.access.user
        target = self._target(username)
        if target.id == viewer.id:
            raise HTTPException(422, "You cannot send messages to yourself.")
        if not self._can_send(target):
            raise HTTPException(403, "This member does not accept messages from you.")

        conversation = self._conversation(viewer.id, target.id)
        if conversation is None:
            user_a_id, user_b_id = self._pair(viewer.id, target.id)
            conversation = Conversation(user_a_id=user_a_id, user_b_id=user_b_id)
            self.db.add(conversation)
        conversation.last_message_at = utcnow()
        self.db.flush()
        message = Message(conversation_id=conversation.id, sender_id=viewer.id, text=text)
        self.db.add(message)
        self.db.flush()
        return self._message(message, viewer.id)

    def mark_read(self, username: str, through_id: int):
        viewer = self.access.user
        target = self._target(username)
        conversation = self._conversation(viewer.id, target.id)
        if conversation is None:
            return
        self.db.execute(
            update(Message).where(
                Message.conversation_id == conversation.id,
                Message.sender_id == target.id,
                Message.id <= through_id,
                Message.read_at.is_(None),
            ).values(read_at=utcnow())
        )
