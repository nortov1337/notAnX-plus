import argparse

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import select

from .auth import Accounts
from .database import Database
from .models import OWNER_ROLE_KEY, AdminEvent, Role
from .schemas import Username
from .settings import Settings


def main():
    parser = argparse.ArgumentParser(description="Manage ownership of this notAnX+ instance.")
    commands = parser.add_subparsers(required=True)
    grant = commands.add_parser("grant-owner", help="Grant the Owner role to an existing account.")
    grant.add_argument("username", help="Username with an optional @ prefix.")
    args = parser.parse_args()
    try:
        username = TypeAdapter(Username).validate_python(args.username.strip().removeprefix("@"))
    except ValidationError:
        grant.error("Enter a valid username.")

    path = Settings.from_environment().database_path
    if not path.is_file():
        parser.exit(1, f"Database not found: {path}\n")
    database = Database(path)
    try:
        database.initialize()
        with database.session.begin() as db:
            database.begin_write(db)
            user = Accounts(db).by_name(username)
            if user is None:
                parser.exit(1, f"Account @{username} not found in {path}.\n")
            if user.is_owner:
                print(f"@{username} already has the Owner role.")
                return
            role = db.scalars(select(Role).where(Role.name_key == OWNER_ROLE_KEY)).one()
            user.roles.append(role)
            db.add(AdminEvent(
                actor="system:cli", action="member_roles_changed",
                target=f"@{username}", detail="Assigned Owner",
            ))
    finally:
        database.engine.dispose()
    print(f"Granted the Owner role to @{username}.")


if __name__ == "__main__":
    main()
