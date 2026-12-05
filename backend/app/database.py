from pathlib import Path

from sqlalchemy import URL, create_engine, event, select, text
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
