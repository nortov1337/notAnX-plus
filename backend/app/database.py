from pathlib import Path

from sqlalchemy import URL, create_engine, event, inspect, select, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


class Base(DeclarativeBase):
    pass


class Database:
    def __init__(self, path: Path):
        self.path = path
        self.engine = create_engine(
            URL.create("sqlite", database=str(path)),
            connect_args={"timeout": 10, "check_same_thread": False},
        )
        event.listen(self.engine, "connect", self._configure_connection)
        self.session = sessionmaker(self.engine, expire_on_commit=False)

    @staticmethod
    def _configure_connection(connection, _record):
        connection.create_function("casefold", 1, str.casefold, deterministic=True)
        cursor = connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys = ON")
        finally:
            cursor.close()

    @staticmethod
    def begin_write(db: Session):
        # Acquire the lock before reading the permissions that authorize a write.
        db.execute(text("BEGIN IMMEDIATE"))

    def initialize(self):
        from .models import Role
        from .permissions import BASE_PERMISSIONS, EVERYONE

        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.engine.connect() as connection:
            connection.exec_driver_sql("PRAGMA journal_mode = WAL")
        with self.session.begin() as db:
            self.begin_write(db)
            Base.metadata.create_all(db.connection())
            session_columns = inspect(db.connection()).get_columns("login_sessions")
            if all(column["name"] != "user_agent" for column in session_columns):
                db.execute(text("ALTER TABLE login_sessions ADD COLUMN user_agent VARCHAR(512)"))
            user_columns = {column["name"] for column in inspect(db.connection()).get_columns("users")}
            for name, ddl in {
                "avatar": "BLOB",
                "avatar_type": "VARCHAR(32)",
                "avatar_updated": "DATETIME",
                "banner": "BLOB",
                "banner_type": "VARCHAR(32)",
                "banner_updated": "DATETIME",
                "dm_privacy": "VARCHAR(20) NOT NULL DEFAULT 'everyone'",
                "friend_request_privacy": "VARCHAR(20) NOT NULL DEFAULT 'everyone'",
            }.items():
                if name not in user_columns:
                    db.execute(text(f"ALTER TABLE users ADD COLUMN {name} {ddl}"))
            self._initialize_owner_role(db)
            if db.scalar(text("PRAGMA user_version")) == 0:
                # Existing moderators already had access to the report queue.
                for role in db.scalars(select(Role)):
                    if "moderate_posts" in role.permissions and "review_reports" not in role.permissions:
                        role.permissions = sorted([*role.permissions, "review_reports"])
                db.execute(text("PRAGMA user_version = 1"))
            if db.scalar(select(Role).where(Role.name_key == EVERYONE)) is None:
                db.add(
                    Role(
                        name=EVERYONE,
                        name_key=EVERYONE,
                        color="#a0a4bc",
                        position=0,
                        permissions=sorted(BASE_PERMISSIONS),
                    )
                )

    @staticmethod
    def _initialize_owner_role(db: Session):
        from .models import OWNER_ROLE_KEY, OWNER_ROLE_POSITION, Role
        from .permissions import ALL_PERMISSIONS

        columns = inspect(db.connection()).get_columns("users")
        legacy = any(column["name"] == "is_owner" for column in columns)
        owner_role = db.scalar(select(Role).where(Role.name_key == OWNER_ROLE_KEY))
        if legacy and owner_role is not None:
            # A user-created role could have used the name before it was reserved.
            taken = set(db.scalars(select(Role.name_key)))
            name = "Owner (legacy)"
            suffix = 2
            while name.casefold() in taken:
                name = f"Owner (legacy {suffix})"
                suffix += 1
            owner_role.name = name
            owner_role.name_key = name.casefold()
            db.flush()
            owner_role = None

        if owner_role is None:
            owner_role = Role(
                name="Owner", name_key=OWNER_ROLE_KEY, color="#fbdca0",
                position=OWNER_ROLE_POSITION, permissions=sorted(ALL_PERMISSIONS),
            )
            db.add(owner_role)
            db.flush()
        elif set(owner_role.permissions) != ALL_PERMISSIONS:
            owner_role.permissions = sorted(ALL_PERMISSIONS)

        if legacy:
            db.execute(text(
                "INSERT INTO user_roles (user_id, role_id) "
                "SELECT id, :role_id FROM users WHERE is_owner = 1"
            ), {"role_id": owner_role.id})
            db.execute(text("DROP INDEX IF EXISTS one_owner"))
            db.execute(text("ALTER TABLE users DROP COLUMN is_owner"))
