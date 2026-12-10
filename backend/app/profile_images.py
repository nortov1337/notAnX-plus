from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import User, utcnow


IMAGE_LIMITS = {"avatar": 2 * 1024 * 1024, "banner": 5 * 1024 * 1024}
IMAGE_TYPES = {
    "image/png": lambda data: data.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/jpeg": lambda data: data.startswith(b"\xff\xd8\xff"),
    "image/gif": lambda data: data.startswith((b"GIF87a", b"GIF89a")),
    "image/webp": lambda data: data.startswith(b"RIFF") and data[8:12] == b"WEBP",
}


class ProfileImages:
    def __init__(self, db: Session):
        self.db = db

    async def save(self, request: Request, user: User, kind: str):
        limit = IMAGE_LIMITS[kind]
        content_length = request.headers.get("content-length", "")
        if not content_length.isascii() or not content_length.isdecimal():
            raise HTTPException(411, "Content-Length is required for image uploads.")
        if len(content_length) > 10 or int(content_length) > limit:
            raise HTTPException(413, f"Images can be up to {limit // (1024 * 1024)} MB.")
        data = await request.body()
        media_type = next((type_ for type_, matches in IMAGE_TYPES.items() if matches(data)), None)
        if media_type is None:
            raise HTTPException(415, "Upload a PNG, JPEG, WebP or GIF image.")
        setattr(user, kind, data)
        setattr(user, kind + "_type", media_type)
        setattr(user, kind + "_updated", utcnow())

    def read(self, user_id: int, kind: str):
        content, media_type = self.db.execute(
            select(getattr(User, kind), getattr(User, kind + "_type")).where(User.id == user_id)
        ).one_or_none() or (None, None)
        if content is None:
            raise HTTPException(404, "Image not set.")
        return content, media_type
