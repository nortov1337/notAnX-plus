from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from .dependencies import Db, SignedIn
from .messages import Messages
from .schemas import ConversationSummary, ConversationView, MessageText, MessageView


router = APIRouter(tags=["messages"])


class MessageCreate(BaseModel):
    text: MessageText


class MessageRead(BaseModel):
    through_id: int = Field(gt=0)


@router.get("/messages")
def conversations(db: Db, access: SignedIn) -> list[ConversationSummary]:
    return Messages(db, access).summaries()


@router.get("/messages/{username}")
def conversation(
    username: str, db: Db, access: SignedIn,
    before: Annotated[int | None, Query(gt=0)] = None,
    after: Annotated[int | None, Query(ge=0)] = None,
) -> ConversationView:
    if before is not None and after is not None:
        raise HTTPException(422, "Use either before or after.")
    return Messages(db, access).thread(username, before=before, after=after)


@router.post("/messages/{username}", status_code=201)
def send_message(username: str, details: MessageCreate, db: Db, access: SignedIn) -> MessageView:
    return Messages(db, access).send(username, details.text)


@router.post("/messages/{username}/read", status_code=204)
def mark_read(username: str, details: MessageRead, db: Db, access: SignedIn):
    Messages(db, access).mark_read(username, details.through_id)
