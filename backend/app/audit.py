from datetime import UTC

from sqlalchemy import select
from sqlalchemy.orm import Session

from .admin_schemas import AuditAction, AuditView
from .models import AdminEvent, User
from .schemas import Page


def record_admin_event(db: Session, actor: User, action: AuditAction, target: str, detail: str = ""):
    db.add(AdminEvent(actor=actor.username, action=action, target=target, detail=detail))


def audit_page(db: Session, before: int | None, action: AuditAction | None, actor: str):
    statement = select(AdminEvent)
    if action is not None:
        statement = statement.where(AdminEvent.action == action)
    if actor := actor.strip().removeprefix("@").lower():
        statement = statement.where(AdminEvent.actor.contains(actor, autoescape=True))
    if before is not None:
        statement = statement.where(AdminEvent.id < before)
    rows = db.scalars(statement.order_by(AdminEvent.id.desc()).limit(21)).all()
    return Page[AuditView](
        items=[
            AuditView(
                id=row.id,
                actor=row.actor,
                action=row.action,
                target=row.target,
                detail=row.detail,
                created_at=row.created_at.replace(tzinfo=UTC),
            )
            for row in rows[:20]
        ],
        next_cursor=rows[19].id if len(rows) > 20 else None,
    )
