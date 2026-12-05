import logging
from collections import defaultdict
from datetime import UTC
from ipaddress import IPv6Address, ip_address

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .admin_schemas import VisitorAccountView, VisitorView
from .auth import COOKIE, token_hash
from .models import LoginSession, User, VisitorAccount, VisitorAddress, utcnow
from .schemas import Page


logger = logging.getLogger(__name__)
BROWSER_HEADERS = (
    "user-agent", "accept-language", "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform",
    "sec-ch-ua-platform-version", "sec-ch-ua-full-version-list", "sec-ch-ua-model",
    "sec-ch-ua-arch", "sec-ch-ua-bitness", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest",
    "dnt", "sec-gpc",
)


def record_visit(request: Request, status: int):
    route = getattr(request.scope.get("route"), "path", "")
    if not request.client or not route or route == "/api/health":
        return
    if not route.startswith("/api/") and (route != "/{path:path}" or status != 200):
        return
    try:
        address = ip_address(request.client.host.split("%", 1)[0])
    except ValueError:
        return
    if isinstance(address, IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped

    metadata = {
        "route": route,
        "method": request.method,
        "status": str(status),
        "scheme": request.url.scheme,
        "http-version": request.scope.get("http_version", ""),
    }
    metadata.update({
        header: request.headers[header][:512] for header in BROWSER_HEADERS if header in request.headers
    })
    session_hash = getattr(request.state, "opened_session_hash", None)
    if session_hash is None:
        token = request.cookies.get(COOKIE)
        if token and len(token) == 43:
            session_hash = token_hash(token)

    try:
        database = request.app.state.database
        with database.session.begin() as db:
            database.begin_write(db)
            now = utcnow()
            user_id = db.scalar(select(LoginSession.user_id).where(
                LoginSession.token_hash == session_hash, LoginSession.expires_at > now,
            )) if session_hash else None
            visit = insert(VisitorAddress).values(
                address=str(address), first_seen=now, last_seen=now, requests=1,
                guest_requests=int(user_id is None), last_request=metadata,
            )
            address_id = db.scalar(visit.on_conflict_do_update(
                index_elements=[VisitorAddress.address],
                set_={
                    "last_seen": now,
                    "requests": VisitorAddress.requests + 1,
                    "guest_requests": VisitorAddress.guest_requests + visit.excluded.guest_requests,
                    "last_request": metadata,
                },
            ).returning(VisitorAddress.id))
            if user_id is not None:
                sign_in = int(status in (200, 201) and route in ("/api/auth/login", "/api/auth/register"))
                account = insert(VisitorAccount).values(
                    address_id=address_id, user_id=user_id, first_seen=now, last_seen=now,
                    requests=1, sign_ins=sign_in,
                )
                db.execute(account.on_conflict_do_update(
                    index_elements=[VisitorAccount.address_id, VisitorAccount.user_id],
                    set_={
                        "last_seen": now, "requests": VisitorAccount.requests + 1,
                        "sign_ins": VisitorAccount.sign_ins + sign_in,
                    },
                ))
    except SQLAlchemyError:
        logger.warning("Could not record visitor information.")


def visitor_page(db: Session, before: int | None, query: str):
    statement = select(VisitorAddress)
    if query:
        statement = statement.where(VisitorAddress.address.contains(query.strip().lower(), autoescape=True))
    if before is not None:
        statement = statement.where(VisitorAddress.id < before)
    rows = db.scalars(statement.order_by(VisitorAddress.id.desc()).limit(21)).all()
    accounts = defaultdict(list)
    if rows:
        linked = db.execute(
            select(VisitorAccount, User.username, User.display_name)
            .join(User, VisitorAccount.user_id == User.id)
            .where(VisitorAccount.address_id.in_([row.id for row in rows[:20]]))
            .order_by(VisitorAccount.requests.desc(), VisitorAccount.last_seen.desc(), VisitorAccount.user_id)
        )
        for observation, username, display_name in linked:
            accounts[observation.address_id].append(VisitorAccountView(
                username=username,
                display_name=display_name,
                first_seen=observation.first_seen.replace(tzinfo=UTC),
                last_seen=observation.last_seen.replace(tzinfo=UTC),
                requests=observation.requests,
                sign_ins=observation.sign_ins,
            ))

    items = []
    for row in rows[:20]:
        address = ip_address(row.address)
        items.append(VisitorView(
            id=row.id, address=row.address, ip_version=address.version, globally_routable=address.is_global,
            first_seen=row.first_seen.replace(tzinfo=UTC), last_seen=row.last_seen.replace(tzinfo=UTC),
            requests=row.requests, guest_requests=row.guest_requests, last_request=row.last_request,
            accounts=accounts[row.id],
        ))
    return Page[VisitorView](items=items, next_cursor=items[-1].id if len(rows) > 20 else None)
