from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .auth import COOKIE, Accounts
from .permissions import Access


READ_METHODS = {"GET", "HEAD", "OPTIONS"}


def get_db(request: Request):
    database = request.app.state.database
    with database.session.begin() as db:
        if request.method not in READ_METHODS:
            database.begin_write(db)
        yield db


Db = Annotated[Session, Depends(get_db, scope="function")]


def get_access(request: Request, db: Db):
    user = Accounts(db).from_token(request.cookies.get(COOKIE))
    return Access(db, user)


def signed_in(access: Annotated[Access, Depends(get_access)]):
    if access.user is None:
        raise HTTPException(401, "Sign in to continue.")
    return access


Viewer = Annotated[Access, Depends(get_access)]
SignedIn = Annotated[Access, Depends(signed_in)]
