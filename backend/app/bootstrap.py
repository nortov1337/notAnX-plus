import argparse
from getpass import getpass

from fastapi import HTTPException
from pydantic import ValidationError

from .auth import Accounts
from .database import Database
from .schemas import SignUp
from .settings import Settings


def main():
    parser = argparse.ArgumentParser(description="Create the owner of this notAnX+ instance.")
    parser.add_argument("username")
    parser.add_argument("--name", required=True)
    args = parser.parse_args()
    password = getpass("Password (10 to 128 characters): ")
    if password != getpass("Confirm password: "):
        parser.exit(1, "Passwords do not match.\n")

    try:
        details = SignUp(username=args.username, display_name=args.name, password=password)
    except ValidationError:
        parser.exit(1, "Check the display name, username, and password length.\n")

    database = Database(Settings.from_environment().database_path)
    database.initialize()
    try:
        with database.session.begin() as db:
            database.begin_write(db)
            Accounts(db).create(details, owner=True)
    except HTTPException as error:
        parser.exit(1, f"{error.detail}\n")
    print(f"Created owner account @{details.username}.")


if __name__ == "__main__":
    main()
