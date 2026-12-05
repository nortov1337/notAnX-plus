from datetime import UTC

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session, joinedload

from .admin_schemas import ReportCreate, ReportDecision, ReportStatus, ReportView
from .audit import record_admin_event
from .models import Post, PostReport, utcnow
from .permissions import Access
from .posts import Posts
from .schemas import Page


class Reports:
    def __init__(self, db: Session, access: Access):
        self.db = db
        self.access = access

    def submit(self, post_id: int, details: ReportCreate):
        post = Posts(self.db, self.access).existing(post_id)
        if post.author_id == self.access.user.id:
            raise HTTPException(422, "You cannot report your own post.")
        self.db.execute(
            insert(PostReport)
            .values(post_id=post_id, reporter_id=self.access.user.id, category=details.category, note=details.note)
            .on_conflict_do_nothing(index_elements=["post_id", "reporter_id"])
        )

    def _can_remove(self, report: PostReport):
        return report.status == "open" and self.access.can_act_on(report.post.author, "moderate_posts")

    def _can_dismiss(self, report: PostReport):
        return report.status == "open" and (
            self.access.is_owner or self.access.can_act_on(report.post.author, "review_reports")
        )

    def _view(self, report: PostReport):
        post = report.post
        return ReportView(
            id=report.id,
            post_id=post.id,
            author=post.author.username,
            reporter=report.reporter.username,
            post_text=None if post.deleted_at else post.text,
            is_reply=post.parent_id is not None,
            category=report.category,
            note=report.note,
            status=report.status,
            created_at=report.created_at.replace(tzinfo=UTC),
            resolved_at=report.resolved_at.replace(tzinfo=UTC) if report.resolved_at else None,
            can_dismiss=self._can_dismiss(report),
            can_remove=self._can_remove(report),
        )

    def page(self, before: int | None, status: ReportStatus | None):
        statement = select(PostReport).options(
            joinedload(PostReport.post).joinedload(Post.author),
            joinedload(PostReport.reporter),
        )
        if status is not None:
            statement = statement.where(PostReport.status == status)
        if before is not None:
            statement = statement.where(PostReport.id < before)
        rows = self.db.scalars(statement.order_by(PostReport.id.desc()).limit(21)).all()
        return Page[ReportView](
            items=[self._view(report) for report in rows[:20]],
            next_cursor=rows[19].id if len(rows) > 20 else None,
        )

    def decide(self, report_id: int, decision: ReportDecision):
        report = self.db.get(PostReport, report_id)
        if report is None:
            raise HTTPException(404, "Report not found.")
        if report.status != "open":
            raise HTTPException(409, "This report has already been resolved. Refresh the queue.")
        if decision.action == "remove":
            if not self._can_remove(report):
                raise HTTPException(403, "You cannot remove content by this member.")
            Posts(self.db, self.access).remove(report.post_id)
        else:
            if not self._can_dismiss(report):
                raise HTTPException(403, "You cannot dismiss this report.")
            report.status = "dismissed"
            report.resolved_at = utcnow()
            record_admin_event(
                self.db, self.access.user, "report_dismissed", f"Report #{report.id}", f"Post #{report.post_id}",
            )
