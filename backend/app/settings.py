import os
from dataclasses import dataclass
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class Settings:
    database_path: Path = ROOT / "data" / "notanx.sqlite3"
    frontend_path: Path = ROOT / "frontend" / "dist"
    secure_cookie: bool = False

    @classmethod
    def from_environment(cls):
        defaults = cls()
        return cls(
            database_path=Path(os.getenv("NOTANX_DATABASE", defaults.database_path)).resolve(),
            secure_cookie=os.getenv("NOTANX_SECURE_COOKIE") == "1",
        )
