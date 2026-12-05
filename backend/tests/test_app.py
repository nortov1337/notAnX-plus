from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.auth import COOKIE, Accounts
from app.bootstrap import main as bootstrap
from app.database import Database
from app.main import create_app
from app.models import OWNER_ROLE_KEY, LoginSession, Post, Role, utcnow
from app.permissions import ALL_PERMISSIONS
from app.schemas import SignUp
from app.settings import Settings


PASSWORD = "example-password"


@pytest.fixture
def clients(tmp_path):
    app = create_app(Settings(database_path=tmp_path / "test.sqlite3"))
    with TestClient(app) as owner:
        database = app.state.database
        with database.session.begin() as db:
            database.begin_write(db)
            user = Accounts(db).create(SignUp(username="owner", display_name="Owner", password=PASSWORD))
            user.roles.append(db.scalars(select(Role).where(Role.name_key == OWNER_ROLE_KEY)).one())
        assert owner.post("/api/auth/login", json={"username": "owner", "password": PASSWORD}).status_code == 200
        yield owner, lambda: TestClient(app)


def register(client, username):
    result = client.post(
        "/api/auth/register",
        json={"username": username, "display_name": username.title(), "password": PASSWORD},
    )
    assert result.status_code == 201
    assert not result.json()["is_owner"]
    assert "HttpOnly" in result.headers["set-cookie"]
    return result.json()


def create_role(client, name, *permissions):
    result = client.post("/api/admin/roles", json={"name": name, "color": "#a78bfa", "permissions": permissions})
    assert result.status_code == 201
    return result.json()


def assign_roles(client, member, *roles):
    return client.put(
        f"/api/admin/members/{member['id']}/roles",
        json={"role_ids": [role["id"] for role in roles]},
    )


def create_post(client, text, parent_id=None):
    result = client.post("/api/posts", json={"text": text, "parent_id": parent_id})
    assert result.status_code == 201
    return result.json()


def test_username_changes_keep_public_links_and_reserve_old_names(clients):
    owner, new_client = clients
    member = new_client()
    account = register(member, "reader")
    post = create_post(member, "A post")
    details = {"username": "New_Reader", "current_password": PASSWORD}
    path = "/api/me/username"

    assert member.patch(path, json={**details, "current_password": "wrong"}).status_code == 403
    assert member.patch(path, json={**details, "username": "owner"}).status_code == 409
    updated = member.patch(path, json=details).json()
    assert updated["id"] == account["id"]
    assert updated["username"] == "new_reader"
    assert member.get("/api/me").json()["username"] == "new_reader"
    assert owner.get("/api/users/reader").json()["username"] == "new_reader"
    assert owner.get("/api/users/reader/posts").json()["items"][0]["id"] == post["id"]

    guest = new_client()
    assert guest.post("/api/auth/login", json={"username": "reader", "password": PASSWORD}).status_code == 401
    assert guest.post("/api/auth/register", json={
        "username": "reader", "display_name": "Another reader", "password": PASSWORD,
    }).status_code == 409
    assert owner.patch(path, json={**details, "username": "reader"}).status_code == 409
    assert member.patch(path, json={**details, "username": "reader"}).json()["username"] == "reader"
    assert guest.get("/api/users/new_reader").json()["id"] == account["id"]


def test_manage_sessions_and_rotate_password(clients):
    owner, new_client = clients
    member = new_client()
    register(member, "reader")
    login = {"username": "reader", "password": PASSWORD}

    def sign_in():
        client = new_client()
        assert client.post("/api/auth/login", json=login, headers={"User-Agent": "Firefox/145"}).status_code == 200
        return client

    sessions_path = "/api/me/sessions"
    other, third = sign_in(), sign_in()
    current = next(row for row in member.get(sessions_path).json() if row["current"])
    other_session = next(row for row in other.get(sessions_path).json() if row["current"])
    owner_session = owner.get(sessions_path).json()[0]
    assert other_session["user_agent"] == "Firefox/145"
    assert member.delete(f"{sessions_path}/{owner_session['id']}").status_code == 404
    assert member.delete(f"{sessions_path}/{current['id']}").status_code == 409
    assert member.delete(f"{sessions_path}/{other_session['id']}").status_code == 204
    assert other.get("/api/me").status_code == 401
    assert third.get("/api/me").status_code == 200
    assert member.delete(sessions_path).status_code == 204
    assert third.get("/api/me").status_code == 401
    assert member.get(sessions_path).json() == [current]

    other = sign_in()
    old_token = member.cookies.get(COOKIE)
    path = "/api/me/password"
    details = {"current_password": PASSWORD, "new_password": "a-new-password"}
    assert member.put(path, json={**details, "current_password": "wrong"}).status_code == 403
    assert member.put(path, json={**details, "new_password": PASSWORD}).status_code == 422
    assert other.get("/api/me").status_code == 200
    assert member.put(path, json=details).status_code == 204
    assert member.cookies.get(COOKIE) != old_token
    assert member.get("/api/me").status_code == 200
    assert other.get("/api/me").status_code == 401
    assert new_client().get("/api/me", headers={"Cookie": f"{COOKIE}={old_token}"}).status_code == 401
    assert other.post("/api/auth/login", json=login).status_code == 401
    assert other.post("/api/auth/login", json={**login, "password": details["new_password"]}).status_code == 200
    assert owner.get("/api/me").status_code == 200


def test_account_export_only_contains_the_members_data(clients):
    owner, new_client = clients
    member = new_client()
    register(member, "reader")
    owner_post = create_post(owner, "Owner post")
    own_post = create_post(member, "Reader post")
    reply = create_post(member, "Reader reply", owner_post["id"])
    removed = create_post(member, "Removed")
    assert member.delete(f"/api/posts/{removed['id']}").status_code == 204
    assert member.put(f"/api/posts/{owner_post['id']}/like").status_code == 200
    assert member.patch("/api/me/username", json={"username": "renamed", "current_password": PASSWORD}).status_code == 200

    path = "/api/me/export"
    assert new_client().get(path).status_code == 401
    response = member.get(path)
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-disposition"] == 'attachment; filename="notanx-account.json"'
    export = response.json()
    assert export["profile"]["username"] == "renamed"
    assert "password_hash" not in export["profile"]
    assert export["previous_usernames"] == ["reader"]
    assert [post["id"] for post in export["posts"]] == [own_post["id"], reply["id"]]
    assert export["liked_post_ids"] == [owner_post["id"]]


def test_legacy_sessions_stay_active_after_database_upgrade(clients):
    owner, _ = clients
    database = owner.app.state.database
    with database.engine.begin() as connection:
        connection.exec_driver_sql("ALTER TABLE login_sessions DROP COLUMN user_agent")
    database.initialize()
    with database.session.begin() as db:
        assert db.scalars(select(LoginSession)).one().user_agent is None
    sessions = owner.get("/api/me/sessions").json()
    assert len(sessions) == 1
    assert sessions[0]["current"]
    assert sessions[0]["user_agent"] is None


def test_owner_role_can_only_be_granted_from_cli(clients, monkeypatch):
    owner, new_client = clients
    member_client = new_client()
    member = register(member_client, "second_owner")
    ordinary = create_role(owner, "Regular")
    role = owner.get("/api/admin/roles").json()[0]
    assert role["name"] == "Owner"
    assert role["is_owner"]
    assert set(role["permissions"]) == ALL_PERMISSIONS
    assert not any(role[key] for key in ("can_edit", "can_delete", "can_reorder"))
    assert assign_roles(owner, member, ordinary).status_code == 200
    assert assign_roles(owner, member, ordinary, role).status_code == 403
    path = f"/api/admin/roles/{role['id']}"
    details = {"name": "Changed", "color": "#ffffff", "permissions": []}
    assert owner.patch(path, json=details).status_code == 403
    assert owner.delete(path).status_code == 403
    assert owner.put("/api/admin/roles/order", json={"role_ids": [ordinary["id"], role["id"]]}).status_code == 409
    assert owner.post("/api/admin/roles", json={**details, "name": "oWnEr"}).status_code == 409
    assert owner.patch(f"/api/admin/roles/{ordinary['id']}", json={**details, "name": "oWnEr"}).status_code == 409

    monkeypatch.setenv("NOTANX_DATABASE", str(owner.app.state.database.path))
    monkeypatch.setattr("sys.argv", ["bootstrap", "grant-owner", "@SECOND_OWNER"])
    bootstrap()
    bootstrap()

    updated = member_client.get("/api/me").json()
    assert updated["is_owner"]
    assert set(updated["permissions"]) == ALL_PERMISSIONS
    assert [badge["name"] for badge in updated["roles"]] == ["Owner", "Regular"]
    assert owner.get("/api/me").json()["is_owner"]
    assert assign_roles(owner, member, ordinary).status_code == 403
    items = owner.get("/api/admin/audit", params={"actor": "system:cli"}).json()["items"]
    assert [item["target"] for item in items] == ["@second_owner"]

    monkeypatch.setattr("sys.argv", ["bootstrap", "grant-owner", "missing"])
    with pytest.raises(SystemExit) as failure:
        bootstrap()
    assert failure.value.code == 1
    assert owner.get("/api/users/missing").status_code == 404


def test_legacy_owner_is_migrated_without_promoting_users_with_old_owner_named_role(tmp_path):
    path = tmp_path / "legacy.sqlite3"
    database = Database(path)
    database.initialize()
    with database.session.begin() as db:
        db.execute(Role.__table__.delete())
        db.connection().exec_driver_sql("ALTER TABLE users ADD COLUMN is_owner BOOLEAN NOT NULL DEFAULT 0")
        db.connection().exec_driver_sql("CREATE UNIQUE INDEX one_owner ON users (is_owner) WHERE is_owner IS 1")
        accounts = Accounts(db)
        owner = accounts.create(SignUp(username="owner", display_name="Original owner", password=PASSWORD))
        member = accounts.create(SignUp(username="member", display_name="Member", password=PASSWORD))
        member.roles.append(Role(
            name="Owner", name_key="owner", color="#aaaaaa", position=1, permissions=["reply"],
        ))
        db.connection().exec_driver_sql("UPDATE users SET is_owner = 1 WHERE id = ?", (owner.id,))
        owner_id = owner.id
    database.engine.dispose()

    with TestClient(create_app(Settings(database_path=path))) as client:
        owner = client.post("/api/auth/login", json={"username": "owner", "password": PASSWORD}).json()
        assert owner["id"] == owner_id
        assert set(owner["permissions"]) == ALL_PERMISSIONS
        assert [role["name"] for role in owner["roles"]] == ["Owner"]
        member = client.get("/api/users/member").json()
        assert not member["is_owner"]
        assert [role["name"] for role in member["roles"]] == ["Owner (legacy)"]
    with TestClient(create_app(Settings(database_path=path))) as client:
        owner = client.get("/api/users/owner").json()
        assert [role["name"] for role in owner["roles"]] == ["Owner"]


def test_public_feed_thread_profile_and_session(clients):
    owner, new_client = clients
    reader = new_client()
    author = register(reader, "reader")
    long_handle = "reader_" + "a" * 17
    long_user = register(new_client(), long_handle)
    assert reader.patch("/api/me", json={"display_name": "Updated", "bio": "Hello"}).status_code == 200
    first = create_post(reader, "A first post")
    second = create_post(owner, "A second post")
    reply = create_post(reader, "A reply", second["id"])

    response = reader.put(f"/api/posts/{second['id']}/like")
    assert response.json()["liked"] is True
    assert reader.put(f"/api/posts/{second['id']}/like").json()["likes"] == 1
    assert reader.delete(f"/api/posts/{second['id']}/like").json()["likes"] == 0
    assert reader.delete(f"/api/posts/{second['id']}").status_code == 403

    guest = new_client()
    first_page = guest.get("/api/posts?limit=1").json()
    assert [post["id"] for post in first_page["items"]] == [second["id"]]
    assert guest.get(f"/api/posts?before={first_page['next_cursor']}").json()["items"][0]["id"] == first["id"]
    assert guest.get("/api/users/reader").json()["display_name"] == "Updated"
    matching = guest.get("/api/users", params={"q": "@read"}).json()["items"]
    assert {user["id"] for user in matching} == {author["id"], long_user["id"]}
    exact = guest.get("/api/users", params={"q": "@" + long_handle}).json()["items"]
    assert [user["id"] for user in exact] == [long_user["id"]]
    assert guest.get("/api/users/reader/posts").json()["items"][0]["id"] == first["id"]
    assert guest.post("/api/posts", json={"text": "Guest"}).status_code == 401

    assert owner.delete(f"/api/posts/{second['id']}").status_code == 204
    assert guest.get(f"/api/posts/{second['id']}").json()["text"] is None
    assert guest.get(f"/api/posts/{second['id']}/replies").json()["items"][0]["id"] == reply["id"]
    assert reader.post("/api/auth/logout").status_code == 204
    assert reader.get("/api/me").status_code == 401


def test_replies_can_nest_five_levels(clients):
    owner, new_client = clients
    reader = new_client()
    register(reader, "reader")
    guest = new_client()
    root = create_post(owner, "Discussion")
    chain = [root]
    for level in range(1, 6):
        parent = chain[-1]
        reply = create_post(reader, f"Reply {level}", parent["id"])
        chain.append(reply)
        assert reply["parent_id"] == parent["id"]
        assert reply["reply_limit_reached"] is (level == 5)
        children = guest.get(f"/api/posts/{parent['id']}/replies").json()["items"]
        assert [child["id"] for child in children] == [reply["id"]]
        assert children[0]["reply_limit_reached"] == reply["reply_limit_reached"]

    leaf = chain[-1]
    too_deep = reader.post("/api/posts", json={"text": "Reply 6", "parent_id": leaf["id"]})
    assert too_deep.status_code == 422
    assert guest.get(f"/api/posts/{leaf['id']}/replies").json()["items"] == []

    middle = chain[2]
    assert reader.delete(f"/api/posts/{middle['id']}").status_code == 204
    children = guest.get(f"/api/posts/{middle['id']}/replies").json()["items"]
    assert [child["id"] for child in children] == [chain[3]["id"]]
    sibling = create_post(reader, "Another fifth-level reply", chain[4]["id"])
    assert sibling["reply_limit_reached"]


def test_roles_respect_hierarchy_and_grant_limits(clients):
    owner, new_client = clients
    lead = new_client()
    lead_user = register(lead, "lead")
    member = new_client()
    member_user = register(member, "member")
    peer = new_client()
    peer_user = register(peer, "peer")
    lead_role = create_role(owner, "Lead", "manage_roles", "manage_members", "moderate_posts")
    lower = create_role(owner, "Member", "publish")
    spare = create_role(owner, "Spare")
    assert assign_roles(owner, lead_user, lead_role).status_code == 200
    assert assign_roles(owner, peer_user, lead_role).status_code == 200
    assert assign_roles(lead, member_user, lower).status_code == 200
    assert assign_roles(lead, peer_user).status_code == 403
    assert assign_roles(lead, member_user, lead_role).status_code == 403
    assert assign_roles(lead, lead_user, spare).status_code == 403
    assert lead.delete(f"/api/admin/roles/{lead_role['id']}").status_code == 403
    assert member.get("/api/admin/roles").status_code == 403

    assert lead.put("/api/admin/roles/order", json={"role_ids": [spare["id"], lower["id"]]}).status_code == 204
    assert lead.put(
        "/api/admin/roles/order", json={"role_ids": [spare["id"], lower["id"], lead_role["id"]]}
    ).status_code == 409
    listed = lead.get("/api/admin/roles").json()
    assert [role["name"] for role in listed] == ["Owner", "Lead", "Spare", "Member", "@everyone"]
    everyone = listed[-1]
    patch = {"name": "@everyone", "color": "#aaaaaa", "permissions": ["reply"]}
    assert lead.patch(f"/api/admin/roles/{everyone['id']}", json=patch).status_code == 403
    assert owner.patch(f"/api/admin/roles/{everyone['id']}", json=patch).status_code == 200
    assert owner.delete(f"/api/admin/roles/{everyone['id']}").status_code == 403
    lower_path = f"/api/admin/roles/{lower['id']}"
    lower_details = {"name": "Member", "color": "#bbbbbb", "permissions": ["publish"]}
    assert lead.patch(lower_path, json=lower_details).status_code == 200
    assert lead.patch(lower_path, json={**lower_details, "permissions": ["publish", "like"]}).status_code == 403
    assert create_post(member, "Role restores publishing")
    assert owner.delete(f"/api/admin/roles/{lower['id']}").status_code == 204
    assert member.post("/api/posts", json={"text": "No permission"}).status_code == 403
    assert lead.post(
        "/api/admin/roles", json={"name": "Extra", "color": "#cccccc", "permissions": ["publish"]}
    ).status_code == 403

    mine = create_post(owner, "Owner's post")
    assert lead.delete(f"/api/posts/{mine['id']}").status_code == 403
    assert owner.patch(f"/api/admin/roles/{everyone['id']}", json={**patch, "permissions": ["publish"]}).is_success
    theirs = create_post(member, "Member's post")
    assert lead.delete(f"/api/posts/{theirs['id']}").status_code == 204


def test_feed_search_matches_post_text_across_pages(clients):
    owner, new_client = clients
    first = create_post(owner, "Отчёт по проекту")
    unrelated = create_post(owner, "Другой пост")
    create_post(owner, "ОТЧЁТ в ответе", unrelated["id"])
    second = create_post(owner, "ОТЧЁТ готов на 100%")
    deleted = create_post(owner, "Удалённый отчёт")
    assert owner.delete(f"/api/posts/{deleted['id']}").status_code == 204

    guest = new_client()
    query = {"q": " оТчЁт ", "limit": 1}
    page = guest.get("/api/posts", params=query).json()
    assert [post["id"] for post in page["items"]] == [second["id"]]
    following = guest.get("/api/posts", params={**query, "before": page["next_cursor"]}).json()
    assert [post["id"] for post in following["items"]] == [first["id"]]
    assert following["next_cursor"] is None
    assert [post["id"] for post in guest.get("/api/posts", params={"q": "%"}).json()["items"]] == [second["id"]]


def test_owner_can_configure_all_default_role_permissions(clients):
    owner, new_client = clients
    member = new_client()
    register(member, "member")
    everyone = owner.get("/api/admin/roles").json()[-1]
    path = f"/api/admin/roles/{everyone['id']}"
    permissions = owner.get("/api/me").json()["permissions"]
    details = {"name": "@everyone", "color": "#aaaaaa", "permissions": permissions}

    updated = owner.patch(path, json=details)
    assert updated.status_code == 200
    assert updated.json()["permissions"] == permissions
    assert member.get("/api/me").json()["can_access_admin"] is True
    assert member.get("/api/me").json()["permissions"] == permissions
    assert member.patch(path, json={**details, "permissions": []}).status_code == 403
    assert owner.patch(path, json={**details, "name": "Everyone"}).status_code == 422
    assert owner.patch(path, json={**details, "permissions": []}).is_success
    assert member.get("/api/me").json()["can_access_admin"] is False
    assert owner.get("/api/me").json()["permissions"] == permissions


def test_other_origins_and_invalid_passwords(clients):
    owner, new_client = clients
    assert owner.post(
        "/api/posts", json={"text": "Cross-origin"}, headers={"Origin": "https://elsewhere.example"}
    ).status_code == 403
    response = new_client().post(
        "/api/auth/register", json={"username": "new", "display_name": "New", "password": "secret"}
    )
    assert response.status_code == 422
    assert "secret" not in response.text


def test_admin_overview_counts_live_content_and_daily_activity(clients):
    owner, new_client = clients
    member = new_client()
    user = register(member, "reader")
    for path in ("overview", "audit", "reports"):
        assert new_client().get("/api/admin/" + path).status_code == 401
        assert member.get("/api/admin/" + path).status_code == 403
    analyst = create_role(owner, "Analyst", "view_analytics")
    assert assign_roles(owner, user, analyst).status_code == 200
    assert member.get("/api/admin/audit").status_code == 403

    recent = create_post(owner, "Current discussion")
    old = create_post(owner, "Older discussion")
    removed = create_post(owner, "Removed discussion")
    reply = create_post(member, "Current reply", recent["id"])
    for post in (recent, old, removed, reply):
        assert member.put(f"/api/posts/{post['id']}/like").status_code == 200
    assert owner.delete(f"/api/posts/{removed['id']}").status_code == 204
    with owner.app.state.database.session.begin() as db:
        db.get(Post, old["id"]).created_at = utcnow() - timedelta(days=30)

    response = member.get("/api/admin/overview?days=7")
    assert response.status_code == 200
    data = response.json()
    assert data["totals"] == {"members": 2, "posts": 2, "replies": 1, "likes": 3}
    activity = data["activity"]
    assert len(activity) == 7
    assert activity[0] == {"date": activity[0]["date"], "registrations": 0, "posts": 0, "replies": 0, "removals": 0}
    assert sum(day["registrations"] for day in activity) == 2
    assert sum(day["posts"] for day in activity) == 2
    assert sum(day["replies"] for day in activity) == 1
    assert sum(day["removals"] for day in activity) == 1
    assert data["active_authors"] == 2
    assert data["popular_posts"] == [{"id": recent["id"], "author": "owner", "text": "Current discussion", "likes": 1}]
    assert owner.get("/api/admin/overview?days=91").status_code == 422


def test_reports_respect_hierarchy_and_follow_post_removal(clients):
    owner, new_client = clients
    moderator = new_client()
    mod_user = register(moderator, "moderator")
    reader = new_client()
    register(reader, "reader")
    role = create_role(owner, "Moderator", "moderate_posts")
    assert assign_roles(owner, mod_user, role).status_code == 200
    post = create_post(reader, "Reported post")
    high_post = create_post(owner, "Owner post")
    details = {"category": "spam", "note": "Repeated content"}
    post_report = f"/api/posts/{post['id']}/reports"
    assert new_client().post(post_report, json=details).status_code == 401
    assert reader.post(post_report, json=details).status_code == 422
    assert moderator.post(post_report, json=details).status_code == 204
    assert moderator.post(post_report, json={"category": "other"}).status_code == 204
    assert owner.post(post_report, json=details).status_code == 204
    assert reader.post(f"/api/posts/{high_post['id']}/reports", json=details).status_code == 204
    queue = moderator.get("/api/admin/reports?status=open").json()["items"]
    assert len(queue) == 3
    protected, *related = queue
    assert not protected["can_remove"] and not protected["can_dismiss"]
    assert related[-1]["category"] == "spam"
    assert moderator.patch(f"/api/admin/reports/{protected['id']}", json={"action": "remove"}).status_code == 403
    assert reader.patch(f"/api/admin/reports/{related[0]['id']}", json={"action": "dismiss"}).status_code == 403
    assert owner.patch(f"/api/admin/reports/{protected['id']}", json={"action": "dismiss"}).status_code == 204

    path = f"/api/admin/reports/{related[0]['id']}"
    assert moderator.patch(path, json={"action": "remove"}).status_code == 204
    assert moderator.patch(path, json={"action": "remove"}).status_code == 409
    assert moderator.get("/api/admin/reports?status=open").json()["items"] == []
    closed = moderator.get("/api/admin/reports?status=removed").json()["items"]
    assert [item["id"] for item in closed] == [item["id"] for item in related]
    assert all(item["resolved_at"] and item["post_text"] is None for item in closed)
    assert reader.get(f"/api/posts/{post['id']}").json()["text"] is None
    assert owner.get("/api/admin/reports?status=dismissed").json()["items"][0]["id"] == protected["id"]
    events = owner.get("/api/admin/audit", params={"action": "post_removed", "actor": "@mod"}).json()["items"]
    assert [(event["actor"], event["target"]) for event in events] == [("moderator", f"Post #{post['id']}")]

    self_removed = create_post(reader, "Reader removes this")
    assert moderator.post(f"/api/posts/{self_removed['id']}/reports", json=details).status_code == 204
    assert reader.delete(f"/api/posts/{self_removed['id']}").status_code == 204
    assert moderator.get("/api/admin/reports?status=open").json()["items"] == []
    assert len(owner.get("/api/admin/audit?action=post_removed").json()["items"]) == 1


def test_audit_tracks_actual_changes_and_admin_filters_compose(clients):
    owner, new_client = clients
    member = new_client()
    user = register(member, "reader")
    role = create_role(owner, "Auditor", "view_audit_log")
    second_role = create_role(owner, "Second")
    assert assign_roles(owner, user, role).status_code == 200
    assert assign_roles(owner, user, role).status_code == 200
    assert owner.put("/api/admin/roles/order", json={"role_ids": [second_role["id"], role["id"]]}).status_code == 204
    details = {"name": "New Auditor", "permissions": ["view_audit_log"], "color": "#aabbcc"}
    for _ in range(2):
        assert owner.patch(f"/api/admin/roles/{role['id']}", json=details).status_code == 200
    assert owner.delete(f"/api/admin/roles/{second_role['id']}").status_code == 204
    data = member.get("/api/admin/audit").json()
    assert [event["action"] for event in data["items"]] == [
        "role_deleted", "role_edited", "roles_reordered", "member_roles_changed", "role_created", "role_created",
    ]
    assert member.get("/api/admin/overview").status_code == 403
    assert member.get("/api/admin/reports").status_code == 403
    assert member.get("/api/admin/audit", params={"actor": "reader"}).json()["items"] == []
    assert owner.get("/api/admin/audit", params={"before": data["items"][-1]["id"]}).json()["items"] == []
    assert owner.get("/api/admin/members", params={"role_id": role["id"], "q": "@read"}).json()["items"][0]["id"] == user["id"]
    assert owner.get("/api/admin/members", params={"role_id": role["id"], "q": "owner"}).json()["items"] == []

    root = create_post(owner, "ОТЧЁТ по проекту")
    first = create_post(member, "Отчёт первый", root["id"])
    second = create_post(member, "Отчёт второй", root["id"])
    create_post(owner, "Отчёт от владельца", root["id"])
    query = {"kind": "replies", "q": "оТчЁт", "author": "@read", "limit": 1}
    data = owner.get("/api/admin/posts", params=query).json()
    assert [item["id"] for item in data["items"]] == [second["id"]]
    following = owner.get("/api/admin/posts", params={**query, "before": data["next_cursor"]}).json()
    assert [item["id"] for item in following["items"]] == [first["id"]]
