from fastapi import APIRouter
from pydantic import BaseModel

from .dependencies import Db, SignedIn
from .messages import Messages
from .schemas import ConversationSummary, ConversationView, MessageText


router = APIRouter(tags=["messages"])


class MessageCreate(BaseModel):
    text: MessageText


@router.get("/messages")
def conversations(db: Db, access: SignedIn) -> list[ConversationSummary]:
    return Messages(db, access).summaries()


@router.get("/messages/{username}")
def conversation(username: str, db: Db, access: SignedIn) -> ConversationView:
    return Messages(db, access).thread(username)


@router.post("/messages/{username}", status_code=201)
def send_message(username: str, details: MessageCreate, db: Db, access: SignedIn) -> ConversationView:
    return Messages(db, access).send(username, details.text)


@router.post("/messages/{username}/read", status_code=204)
def mark_read(username: str, db: Db, access: SignedIn):
    Messages(db, access).mark_read(username)
