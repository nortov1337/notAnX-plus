from datetime import date, datetime, time, timedelta

from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session

from .admin_schemas import AdminOverview, CommunityTotals, DailyActivity, PopularPost
from .models import Like, Post, User, utcnow


def community_overview(db: Session, days: int):
    now = utcnow()
    today = now.date()
    first_day = today - timedelta(days=days - 1)
    start = datetime.combine(first_day, time.min)
    live = Post.deleted_at.is_(None)
    root = Post.parent_id.is_(None)
    reply = Post.parent_id.is_not(None)

    def post_count(kind):
        return select(func.count()).select_from(Post).where(live, kind).scalar_subquery()

    totals = db.execute(select(
        select(func.count()).select_from(User).scalar_subquery().label("members"),
        post_count(root).label("posts"),
        post_count(reply).label("replies"),
        select(func.count()).select_from(Like).join(Post).where(live).scalar_subquery().label("likes"),
    )).one()

    dates = [first_day + timedelta(days=offset) for offset in range(days)]
    activity = {day: DailyActivity(date=day) for day in dates}
    for day, count in db.execute(
        select(func.date(User.created_at), func.count())
        .where(User.created_at.between(start, now))
        .group_by(func.date(User.created_at))
    ):
        activity[date.fromisoformat(day)].registrations = count
    for day, is_reply, count in db.execute(
        select(func.date(Post.created_at), reply, func.count())
        .where(Post.created_at.between(start, now))
        .group_by(func.date(Post.created_at), reply)
    ):
        row = activity[date.fromisoformat(day)]
        if is_reply:
            row.replies = count
        else:
            row.posts = count
    for day, count in db.execute(
        select(func.date(Post.deleted_at), func.count())
        .where(Post.deleted_at.between(start, now))
        .group_by(func.date(Post.deleted_at))
    ):
        activity[date.fromisoformat(day)].removals = count

    author_count = db.scalar(
        select(func.count(distinct(Post.author_id))).where(Post.created_at.between(start, now))
    )
    likes = func.count(Like.post_id)
    popular = db.execute(
        select(Post.id, User.username.label("author"), Post.text, likes.label("likes"))
        .select_from(Post)
        .join(User, User.id == Post.author_id)
        .join(Like, Like.post_id == Post.id)
        .where(root, live, Post.created_at.between(start, now))
        .group_by(Post.id, User.username, Post.text)
        .order_by(likes.desc(), Post.id.desc())
        .limit(5)
    ).mappings()

    return AdminOverview(
        totals=CommunityTotals.model_validate(totals._mapping),
        activity=list(activity.values()),
        popular_posts=[PopularPost.model_validate(post) for post in popular],
        active_authors=author_count,
    )
