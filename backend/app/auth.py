import hashlib
import hmac
import secrets
from datetime import timedelta

from fastapi import HTTPException, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .models import LoginSession, Role, User, utcnow
from .schemas import SignIn, SignUp


COOKIE = "notanx_session"
SESSION_LIFETIME = timedelta(days=14)


def derive_key(password: str, salt: bytes):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=2).hex()


def token_hash(token: str):
    return hashlib.sha256(token.encode()).hexdigest()


class Accounts:
    def __init__(self, db: Session):
        self.db = db

    def by_name(self, username: str):
        return self.db.scalar(select(User).where(User.username == username.lower()))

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

    def create(self, details: SignUp, *, owner: bool = False):
        if self.by_name(details.username):
            raise HTTPException(409, "This username is already taken.")
        if owner and self.db.scalar(select(User.id).where(User.is_owner.is_(True))) is not None:
            raise HTTPException(409, "An owner already exists.")

        salt = secrets.token_bytes(16)
        user = User(
            username=details.username,
            display_name=details.display_name,
            password_hash=f"{salt.hex()}:{derive_key(details.password, salt)}",
            is_owner=owner,
        )
        self.db.add(user)
        self.db.flush()
        return user

    def authenticate(self, details: SignIn):
        user = self.by_name(details.username)
        salt, expected = user.password_hash.split(":") if user else ("00" * 16, "0" * 128)
        actual = derive_key(details.password, bytes.fromhex(salt))
        if not hmac.compare_digest(actual, expected) or user is None:
            raise HTTPException(401, "Incorrect username or password.")
        return user

    def from_token(self, token: str | None):
        if not token or len(token) != 43:
            return None
        session = self.db.get(LoginSession, token_hash(token))
        return session.user if session and session.expires_at > utcnow() else None

    def end_session(self, token: str | None):
        if token and len(token) == 43:
            self.db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))

    def start_session(self, user: User, previous_token: str | None, response: Response, *, secure: bool):
        self.end_session(previous_token)
        self.db.execute(delete(LoginSession).where(LoginSession.expires_at <= utcnow()))
        token = secrets.token_urlsafe(32)
        self.db.add(
            LoginSession(
                token_hash=token_hash(token),
                user_id=user.id,
                expires_at=utcnow() + SESSION_LIFETIME,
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
