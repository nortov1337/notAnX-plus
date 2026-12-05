import hashlib
import hmac
import secrets
from datetime import UTC, timedelta

from fastapi import HTTPException, Response
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from .models import Like, LoginSession, Post, PreviousUsername, Role, User, utcnow
from .schemas import AccountExport, ExportedPost, PasswordEdit, SessionView, SignIn, SignUp, UserView


COOKIE = "notanx_session"
SESSION_LIFETIME = timedelta(days=14)


def derive_key(password: str, salt: bytes):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=2).hex()


def token_hash(token: str):
    return hashlib.sha256(token.encode()).hexdigest()


def new_password_hash(password: str):
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}:{derive_key(password, salt)}"


def password_matches(password: str, stored_hash: str):
    salt, expected = stored_hash.split(":")
    return hmac.compare_digest(derive_key(password, bytes.fromhex(salt)), expected)


class Accounts:
    def __init__(self, db: Session):
        self.db = db

    def by_name(self, username: str):
        return self.db.scalar(select(User).where(User.username == username.lower()))

    def public_profile(self, username: str):
        username = username.lower()
        previous_owner = select(PreviousUsername.user_id).where(PreviousUsername.username == username).scalar_subquery()
        return self.db.scalar(select(User).where(or_(User.username == username, User.id == previous_owner)))

    def search(self, query: str, before: int | None, limit: int, *, role_id: int | None = None):
        statement = select(User)
        query = query.strip().removeprefix("@").lower()
        if query:
            statement = statement.where(User.username.contains(query, autoescape=True))
        if role_id is not None:
            statement = statement.where(User.roles.any(Role.id == role_id))
        if before is not None:
            statement = statement.where(User.id < before)
        return self.db.scalars(statement.order_by(User.id.desc()).limit(limit)).all()

    def create(self, details: SignUp):
        if self.public_profile(details.username):
            raise HTTPException(409, "This username is already taken.")
        user = User(
            username=details.username,
            display_name=details.display_name,
            password_hash=new_password_hash(details.password),
        )
        self.db.add(user)
        self.db.flush()
        return user

    def authenticate(self, details: SignIn):
        user = self.by_name(details.username)
        stored_hash = user.password_hash if user else "00" * 16 + ":" + "0" * 128
        if not password_matches(details.password, stored_hash) or user is None:
            raise HTTPException(401, "Incorrect username or password.")
        return user

    @staticmethod
    def confirm_password(user: User, password: str):
        if not password_matches(password, user.password_hash):
            raise HTTPException(403, "The current password is incorrect.")

    def change_username(self, user: User, username: str, password: str):
        self.confirm_password(user, password)
        if username == user.username:
            return
        existing = self.public_profile(username)
        if existing and existing.id != user.id:
            raise HTTPException(409, "This username is already taken.")
        reclaimed = self.db.get(PreviousUsername, username)
        if reclaimed:
            self.db.delete(reclaimed)
        self.db.add(PreviousUsername(username=user.username, user_id=user.id))
        user.username = username

    def change_password(self, user: User, details: PasswordEdit):
        self.confirm_password(user, details.current_password)
        if details.new_password == details.current_password:
            raise HTTPException(422, "Choose a password different from your current password.")
        user.password_hash = new_password_hash(details.new_password)
        self.revoke_all_sessions(user)

    def export(self, user: User):
        posts = self.db.execute(
            select(Post.id, Post.parent_id, Post.text, Post.created_at)
            .where(Post.author_id == user.id, Post.deleted_at.is_(None))
            .order_by(Post.id)
        )
        return AccountExport(
            profile=UserView.from_user(user),
            previous_usernames=list(self.db.scalars(
                select(PreviousUsername.username).where(PreviousUsername.user_id == user.id)
                .order_by(PreviousUsername.username)
            )),
            posts=[
                ExportedPost(id=id_, parent_id=parent_id, text=text, created_at=created_at.replace(tzinfo=UTC))
                for id_, parent_id, text, created_at in posts
            ],
            liked_post_ids=list(self.db.scalars(
                select(Like.post_id).join(Post).where(Like.user_id == user.id, Post.deleted_at.is_(None))
                .order_by(Like.post_id)
            )),
        )

    def from_token(self, token: str | None):
        if not token or len(token) != 43:
            return None
        session = self.db.get(LoginSession, token_hash(token))
        return session.user if session and session.expires_at > utcnow() else None

    def end_session(self, token: str | None):
        if token and len(token) == 43:
            self.db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))

    def active_sessions(self, user: User):
        return self.db.scalars(
            select(LoginSession).where(LoginSession.user_id == user.id, LoginSession.expires_at > utcnow())
            .order_by(LoginSession.expires_at.desc(), LoginSession.token_hash)
        )

    def sessions(self, user: User, current_token: str):
        current_hash = token_hash(current_token)
        return [
            SessionView(
                # The public ID is derived from the stored hash and never used for authentication.
                id=token_hash(row.token_hash),
                user_agent=row.user_agent,
                current=row.token_hash == current_hash,
                created_at=(row.expires_at - SESSION_LIFETIME).replace(tzinfo=UTC),
                expires_at=row.expires_at.replace(tzinfo=UTC),
            )
            for row in self.active_sessions(user)
        ]

    def revoke_session(self, user: User, current_token: str, session_id: str):
        current_hash = token_hash(current_token)
        for row in self.active_sessions(user):
            if token_hash(row.token_hash) == session_id:
                if row.token_hash == current_hash:
                    raise HTTPException(409, "Use Sign out to end your current session.")
                self.db.delete(row)
                return
        raise HTTPException(404, "Session not found.")

    def revoke_other_sessions(self, user: User, current_token: str):
        self.db.execute(delete(LoginSession).where(
            LoginSession.user_id == user.id, LoginSession.token_hash != token_hash(current_token),
        ))

    def revoke_all_sessions(self, user: User):
        self.db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))

    def start_session(
        self, user: User, previous_token: str | None, response: Response, *, secure: bool, user_agent: str,
    ):
        self.end_session(previous_token)
        self.db.execute(delete(LoginSession).where(LoginSession.expires_at <= utcnow()))
        token = secrets.token_urlsafe(32)
        hashed = token_hash(token)
        self.db.add(
            LoginSession(
                token_hash=hashed,
                user_id=user.id,
                expires_at=utcnow() + SESSION_LIFETIME,
                user_agent=user_agent[:512] or None,
            )
        )
        response.set_cookie(
            COOKIE,
            token,
            max_age=int(SESSION_LIFETIME.total_seconds()),
            httponly=True,
            secure=secure,
            samesite="strict",
        )
        return hashed
