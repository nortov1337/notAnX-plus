from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.auth import COOKIE, Accounts
from app.bootstrap import main as bootstrap
from app.database import Database
from app.main import create_app
from app.models import OWNER_ROLE_KEY, LoginSession, Post, Role, VisitorAccount, utcnow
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


def test_bookmarks_are_private_and_support_posts_and_replies(clients):
    owner, new_client = clients
    member = new_client()
    register(member, "reader")
    guest = new_client()
    post = create_post(owner, "A post")
    reply = create_post(owner, "A reply", post["id"])
    collection = "/api/bookmarks"
    post_path = f"/api/posts/{post['id']}"
    reply_path = f"/api/posts/{reply['id']}"

    assert guest.get(collection).status_code == 401
    assert guest.put(post_path + "/bookmark").status_code == 401
    assert guest.delete(post_path + "/bookmark").status_code == 401
    for path in (post_path, post_path, reply_path):
        assert member.put(path + "/bookmark").status_code == 204

    first_page = member.get(collection, params={"limit": 1}).json()
    assert [item["id"] for item in first_page["items"]] == [reply["id"]]
    assert first_page["items"][0]["saved"] is True
    second_page = member.get(collection, params={"before": first_page["next_cursor"]}).json()
    assert [item["id"] for item in second_page["items"]] == [post["id"]]
    assert owner.get(collection).json()["items"] == []
    assert owner.get(post_path).json()["saved"] is False
    assert guest.get(post_path).json()["saved"] is False
    assert member.get(post_path).json()["top_reply"]["saved"] is True

    assert owner.delete(reply_path + "/bookmark").status_code == 204
    assert member.delete(post_path + "/bookmark").status_code == 204
    assert member.delete(post_path + "/bookmark").status_code == 204
    assert member.get(post_path).json()["saved"] is False
    assert [item["id"] for item in member.get(collection).json()["items"]] == [reply["id"]]
    assert owner.delete(reply_path).status_code == 204
    assert member.get(collection).json()["items"] == []
    assert member.put(reply_path + "/bookmark").status_code == 404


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


def test_reset_all_sessions_signs_out_current_and_other_devices(clients):
    owner, new_client = clients
    member, other = new_client(), new_client()
    register(member, "reader")
    assert other.post("/api/auth/login", json={"username": "reader", "password": PASSWORD}).status_code == 200
    token = member.cookies.get(COOKIE)

    assert member.delete("/api/me/sessions/all").status_code == 204
    assert COOKIE not in member.cookies
    assert other.get("/api/me").status_code == 401
    assert member.get("/api/me", headers={"Cookie": f"{COOKIE}={token}"}).status_code == 401
    assert owner.get("/api/me").status_code == 200


def test_delete_account_removes_data_and_preserves_other_members_replies(clients):
    owner, new_client = clients
    member, other = new_client(), new_client()
    account = register(member, "reader")
    assert other.post("/api/auth/login", json={"username": "reader", "password": PASSWORD}).status_code == 200
    assert member.patch("/api/me/username", json={
        "username": "new_reader", "current_password": PASSWORD,
    }).status_code == 200
    root = create_post(owner, "Owner post")
    owned_reply = create_post(member, "Reader reply", root["id"])
    nested_owned = create_post(member, "Another reader reply", owned_reply["id"])
    surviving_reply = create_post(owner, "Keep this reply", nested_owned["id"])
    owned_root = create_post(member, "Reader post")
    promoted = create_post(owner, "Keep this one too", owned_root["id"])
    assert owner.post(f"/api/posts/{owned_root['id']}/reports", json={"category": "spam"}).status_code == 204
    assert member.post(f"/api/posts/{root['id']}/reports", json={"category": "spam"}).status_code == 204
    assert member.put(f"/api/posts/{root['id']}/like").json()["likes"] == 1

    path = "/api/me"
    assert member.request("DELETE", path, json={"current_password": "wrong"}).status_code == 403
    assert owner.request("DELETE", path, json={"current_password": PASSWORD}).status_code == 409
    assert member.request("DELETE", path, json={"current_password": PASSWORD}).status_code == 204
    assert COOKIE not in member.cookies
    assert other.get(path).status_code == 401
    for username in ("reader", "new_reader"):
        assert owner.get(f"/api/users/{username}").status_code == 404
    for post in (owned_root, owned_reply, nested_owned):
        assert owner.get(f"/api/posts/{post['id']}").status_code == 404
    assert owner.get(f"/api/posts/{root['id']}").json()["likes"] == 0
    assert owner.get(f"/api/posts/{surviving_reply['id']}").json()["parent_id"] == root["id"]
    assert owner.get(f"/api/posts/{promoted['id']}").json()["parent_id"] is None
    assert owner.get("/api/admin/reports").json()["items"] == []
    with owner.app.state.database.session() as db:
        assert db.scalar(select(VisitorAccount).where(VisitorAccount.user_id == account["id"])) is None


def test_admin_info_records_guest_and_account_activity_by_server_ip(clients):
    owner, _ = clients
    shared = ("2001:4860::1234", 12345)
    member = TestClient(owner.app, client=shared)
    other = TestClient(owner.app, client=shared)
    guest = TestClient(owner.app, client=("198.51.100.8", 12345))
    path = "/api/admin/info"
    assert guest.get("/api/posts?private=example", headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 200
    assert guest.get(path).status_code == 401
    account = register(member, "reader")
    register(other, "another")
    assert assign_roles(owner, account, create_role(owner, "Auditor", "view_audit_log")).status_code == 200
    assert member.get(path).status_code == 403
    assert member.get("/api/me", headers={"User-Agent": "Example Browser", "Accept-Language": "uk"}).status_code == 200

    response = owner.get(path)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    visitors = {row["address"]: row for row in response.json()["items"]}
    assert "1.1.1.1" not in visitors
    assert visitors["198.51.100.8"]["guest_requests"] == 2
    assert visitors["198.51.100.8"]["accounts"] == []
    observed = visitors[shared[0]]
    assert observed["ip_version"] == 6
    assert observed["requests"] == 4
    assert [row["username"] for row in observed["accounts"]] == ["reader", "another"]
    assert observed["accounts"][0]["sign_ins"] == 1
    assert observed["last_request"]["user-agent"] == "Example Browser"
    assert observed["last_request"]["accept-language"] == "uk"
    assert "cookie" not in observed["last_request"]
    assert len(owner.get(path, params={"q": shared[0]}).json()["items"]) == 1
    visitor_role = create_role(owner, "Visitor analyst", "view_visitor_info")
    assert assign_roles(owner, account, visitor_role).status_code == 200
    assert member.get("/api/me").json()["can_access_admin"] is True
    assert member.get(path, params={"q": shared[0]}).json()["items"][0]["address"] == shared[0]
    assert member.get("/api/admin/audit").status_code == 403
    assert assign_roles(owner, account).status_code == 200
    assert member.get(path).status_code == 403


def test_admin_info_includes_visits_to_frontend_without_api_requests(tmp_path):
    frontend = tmp_path / "dist"
    (frontend / "assets").mkdir(parents=True)
    (frontend / "index.html").write_text("<html>notAnX+</html>", encoding="utf-8")
    app = create_app(Settings(database_path=tmp_path / "test.sqlite3", frontend_path=frontend))
    with TestClient(app, client=("198.51.100.10", 12345)) as visitor:
        assert visitor.get("/settings", headers={"User-Agent": "No JavaScript"}).status_code == 200
        with app.state.database.session.begin() as db:
            user = Accounts(db).create(SignUp(username="owner", display_name="Owner", password=PASSWORD))
            user.roles.append(db.scalars(select(Role).where(Role.name_key == OWNER_ROLE_KEY)).one())
        owner = TestClient(app)
        assert owner.post("/api/auth/login", json={"username": "owner", "password": PASSWORD}).status_code == 200
        [visit] = owner.get("/api/admin/info").json()["items"]
        assert visit["address"] == "198.51.100.10"
        assert visit["guest_requests"] == 1
        assert visit["last_request"]["user-agent"] == "No JavaScript"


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
    guest = new_client()
    assert guest.get("/api/users/reader/replies").json()["items"][0]["id"] == reply["id"]
    assert guest.get("/api/users/reader/likes").json()["items"][0]["id"] == second["id"]
    assert reader.delete(f"/api/posts/{second['id']}/like").json()["likes"] == 0
    assert guest.get("/api/users/reader/likes").json()["items"] == []
    assert reader.delete(f"/api/posts/{second['id']}").status_code == 403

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


def test_following_feed_shows_only_followed_authors(clients):
    _, new_client = clients
    reader = new_client()
    register(reader, "reader")
    writer = new_client()
    register(writer, "writer")
    stranger = new_client()
    register(stranger, "stranger")

    followed_post = create_post(writer, "Followed post")
    create_post(stranger, "Stranger post")
    create_post(reader, "Own post")

    guest = new_client()
    assert guest.get("/api/posts", params={"feed": "following"}).status_code == 401
    assert guest.get("/api/users/writer").json()["is_following"] is False

    follow_path = "/api/users/writer/follow"
    profile = reader.get("/api/users/writer").json()
    assert profile["followers"] == 0
    assert profile["is_following"] is False
    assert reader.put(follow_path).json()["is_following"] is True
    assert reader.put(follow_path).json()["followers"] == 1
    assert reader.get("/api/users/reader").json()["following"] == 1
    assert writer.get("/api/users/writer").json()["followers"] == 1
    assert reader.put("/api/users/reader/follow").status_code == 422
    assert reader.put("/api/users/missing/follow").status_code == 404

    feed = reader.get("/api/posts", params={"feed": "following"}).json()["items"]
    assert [post["id"] for post in feed] == [followed_post["id"]]

    assert reader.delete(follow_path).json()["followers"] == 0
    assert reader.get("/api/posts", params={"feed": "following"}).json()["items"] == []
    assert len(reader.get("/api/posts").json()["items"]) == 3


def test_top_reply_prefers_likes_then_age_and_skips_deleted_replies(clients):
    owner, new_client = clients
    reader = new_client()
    register(reader, "reader")
    guest = new_client()
    root = create_post(owner, "Discussion")
    path = f"/api/posts/{root['id']}"
    assert guest.get(path).json()["top_reply"] is None

    older = create_post(reader, "First reply", root["id"])
    newer = create_post(reader, "Second reply", root["id"])
    nested = create_post(reader, "Nested reply", older["id"])
    newer_like = f"/api/posts/{newer['id']}/like"
    older_like = f"/api/posts/{older['id']}/like"
    assert owner.put(f"/api/posts/{nested['id']}/like").status_code == 200
    assert guest.get(path).json()["top_reply"]["id"] == older["id"]

    assert owner.put(newer_like).status_code == 200
    for location in ("/api/posts", "/api/users/owner/posts"):
        preview = owner.get(location).json()["items"][0]["top_reply"]
        assert preview["id"] == newer["id"]
        assert preview["liked"]
        assert "top_reply" not in preview
    assert not guest.get(path).json()["top_reply"]["liked"]

    assert owner.put(older_like).status_code == 200
    assert guest.get(path).json()["top_reply"]["id"] == older["id"]
    assert owner.delete(older_like).status_code == 200
    assert guest.get(path).json()["top_reply"]["id"] == newer["id"]
    assert reader.delete(f"/api/posts/{newer['id']}").status_code == 204
    assert guest.get(path).json()["top_reply"]["id"] == older["id"]
    assert reader.delete(f"/api/posts/{older['id']}").status_code == 204
    assert guest.get(path).json()["top_reply"] is None


def test_reply_accepts_up_to_two_attachments(clients):
    owner, new_client = clients
    reader = new_client()
    register(reader, "reader")
    guest = new_client()
    root = create_post(owner, "Discussion")
    replies = f"/api/posts/{root['id']}/replies"
    files = [
        ("attachments", ("notes.txt", b"Notes")),
        ("attachments", ("example.html", b"<h1>Example</h1>")),
    ]
    assert guest.post(replies, data={"text": "Guest reply"}, files=files).status_code == 401
    assert reader.post(replies, data={"text": "Three files"}, files=[*files, files[0]]).status_code == 400
    assert reader.post(replies, data={"text": "Oversized"}, files=[
        ("attachments", ("big.bin", b"x" * (5 * 1024 * 1024 + 1))),
    ]).status_code == 413
    assert guest.get(replies).json()["items"] == []

    response = reader.post(replies, data={"text": "Two files"}, files=files)
    assert response.status_code == 201
    reply = response.json()
    assert [file["name"] for file in reply["attachments"]] == ["notes.txt", "example.html"]
    assert guest.get(f"/api/posts/{root['id']}").json()["top_reply"]["attachments"] == reply["attachments"]
    attachment_id = reply["attachments"][1]["id"]
    download = f"/api/posts/{reply['id']}/attachments/{attachment_id}"
    response = guest.get(download)
    assert response.content == b"<h1>Example</h1>"
    assert response.headers["content-type"] == "application/octet-stream"
    assert response.headers["content-disposition"].startswith("attachment;")
    assert guest.get(f"/api/posts/{root['id']}/attachments/{attachment_id}").status_code == 404
    assert reader.delete(f"/api/posts/{reply['id']}").status_code == 204
    assert guest.get(download).status_code == 404


def test_profile_images_can_be_uploaded_and_served(clients):
    owner, new_client = clients
    reader = new_client()
    account = register(reader, "reader")
    guest = new_client()
    assert account["avatar_url"] is None
    assert account["banner_url"] is None
    assert guest.put("/api/me/avatar", content=b"nope", headers={"Content-Type": "image/png"}).status_code == 401
    assert reader.put("/api/me/avatar", content=b"nope", headers={"Content-Type": "image/png"}).status_code == 415
    oversized = b"\x89PNG\r\n\x1a\n" + b"x" * (2 * 1024 * 1024)
    assert reader.put("/api/me/avatar", content=oversized, headers={"Content-Type": "image/png"}).status_code == 413

    avatar = b"\x89PNG\r\n\x1a\navatar"
    response = reader.put("/api/me/avatar", content=avatar, headers={"Content-Type": "image/png"})
    assert response.status_code == 200
    account = response.json()
    avatar_url = account["avatar_url"]
    assert avatar_url.startswith(f"/api/users/{account['id']}/avatar?v=")
    image = guest.get(avatar_url)
    assert image.content == avatar
    assert image.headers["content-type"] == "image/png"
    assert image.headers["cache-control"] == "public, max-age=86400"

    banner = b"\xff\xd8\xffbanner"
    banner_url = reader.put(
        "/api/me/banner", content=banner, headers={"Content-Type": "image/jpeg"}
    ).json()["banner_url"]
    assert guest.get(banner_url).content == banner
    assert guest.get(f"/api/users/{account['id']}/banner").headers["content-type"] == "image/jpeg"
    profile = guest.get("/api/users/reader").json()
    assert profile["avatar_url"] == avatar_url
    assert profile["banner_url"] == banner_url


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
    role = create_role(owner, "Moderator", "moderate_posts", "review_reports")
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


def test_report_review_can_be_granted_separately_from_content_moderation(clients):
    owner, new_client = clients
    reviewer = new_client()
    moderator = new_client()
    reader = new_client()
    reviewer_user = register(reviewer, "reviewer")
    moderator_user = register(moderator, "moderator")
    register(reader, "reader")
    assert assign_roles(owner, reviewer_user, create_role(owner, "Reviewer", "review_reports")).status_code == 200
    assert assign_roles(owner, moderator_user, create_role(owner, "Moderator", "moderate_posts")).status_code == 200

    post = create_post(reader, "Reported post")
    assert owner.post(f"/api/posts/{post['id']}/reports", json={"category": "spam"}).status_code == 204
    queue = "/api/admin/reports"
    [report] = reviewer.get(queue).json()["items"]
    path = f"{queue}/{report['id']}"
    assert report["can_dismiss"] and not report["can_remove"]
    assert reviewer.get("/api/admin/posts").status_code == 403
    assert reviewer.patch(path, json={"action": "remove"}).status_code == 403
    assert moderator.get("/api/admin/posts").status_code == 200
    assert moderator.get(queue).status_code == 403
    assert moderator.patch(path, json={"action": "dismiss"}).status_code == 403
    assert reviewer.patch(path, json={"action": "dismiss"}).status_code == 204


def test_upgrade_preserves_report_access_without_restoring_revoked_permissions(clients):
    owner, _ = clients
    database = owner.app.state.database
    role = create_role(owner, "Legacy moderator", "moderate_posts")
    with database.engine.begin() as connection:
        connection.exec_driver_sql("PRAGMA user_version = 0")

    database.initialize()
    with database.session.begin() as db:
        assert db.get(Role, role["id"]).permissions == ["moderate_posts", "review_reports"]

    assert owner.patch(f"/api/admin/roles/{role['id']}", json={
        "name": role["name"], "color": role["color"], "permissions": ["moderate_posts"],
    }).status_code == 200
    database.initialize()
    with database.session.begin() as db:
        assert db.get(Role, role["id"]).permissions == ["moderate_posts"]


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


def test_friends_requests_follow_privacy_rules(clients):
    _, new_client = clients
    alice, bob, carol, dave = new_client(), new_client(), new_client(), new_client()
    register(alice, "alice")
    bob_id = register(bob, "bob")["id"]
    register(carol, "carol")
    register(dave, "dave")
    guest = new_client()

    profile = bob.get("/api/users/alice").json()
    assert profile["friend_state"] == "none"
    assert profile["can_send_friend_request"] is True
    assert profile["friends"] == 0
    assert guest.get("/api/users/alice").json()["can_send_friend_request"] is False

    assert bob.put("/api/users/alice/friend").json()["friend_state"] == "outgoing"
    assert alice.get("/api/users/bob").json()["friend_state"] == "incoming"
    assert [user["id"] for user in alice.get("/api/me/friend-requests").json()] == [bob_id]
    assert alice.get("/api/me").json()["friend_requests"] == 1

    assert alice.put("/api/users/bob/friend").json()["friend_state"] == "friends"
    assert alice.get("/api/users/bob").json()["friends"] == 1
    assert bob.get("/api/users/alice").json()["friend_state"] == "friends"
    assert alice.get("/api/me/friend-requests").json() == []

    assert bob.delete("/api/users/alice/friend").json()["friend_state"] == "none"
    assert bob.get("/api/users/alice").json()["friends"] == 0

    carol.put("/api/users/alice/friend")
    alice.put("/api/users/carol/friend")
    dave.put("/api/users/carol/friend")
    carol.put("/api/users/dave/friend")

    path = "/api/me/privacy"
    assert alice.patch(path, json={"dm_privacy": "nobody", "friend_request_privacy": "nobody"}).status_code == 200
    assert bob.get("/api/users/alice").json()["can_send_friend_request"] is False
    assert bob.put("/api/users/alice/friend").status_code == 403

    assert alice.patch(path, json={
        "dm_privacy": "nobody", "friend_request_privacy": "friends_of_friends",
    }).json()["friend_request_privacy"] == "friends_of_friends"
    assert bob.put("/api/users/alice/friend").status_code == 403
    assert dave.get("/api/users/alice").json()["can_send_friend_request"] is True
    assert dave.put("/api/users/alice/friend").status_code == 200

    assert alice.patch(path, json={"dm_privacy": "nobody", "friend_request_privacy": "everyone"}).status_code == 200
    assert bob.put("/api/users/alice/friend").status_code == 200
    assert alice.get("/api/me").json()["dm_privacy"] == "nobody"
    assert guest.patch(path, json={"dm_privacy": "everyone", "friend_request_privacy": "everyone"}).status_code == 401
    assert alice.get("/api/me").json()["friend_requests"] == 2


def test_direct_messages_respect_privacy_and_unread_state(clients):
    _, new_client = clients
    alice, bob = new_client(), new_client()
    register(alice, "alice")
    register(bob, "bob")
    guest = new_client()

    assert guest.get("/api/messages").status_code == 401
    assert guest.get("/api/messages/alice").status_code == 401
    assert bob.get("/api/messages").json() == []
    empty = bob.get("/api/messages/alice").json()
    assert empty["user"]["username"] == "alice"
    assert empty["messages"] == []
    assert empty["can_send"] is True
    assert bob.post("/api/messages/missing", json={"text": "Hi"}).status_code == 404
    assert bob.post("/api/messages/bob", json={"text": "Hi"}).status_code == 422
    assert bob.post("/api/messages/alice", json={"text": "   "}).status_code == 422

    sent = bob.post("/api/messages/alice", json={"text": "Hi Alice"}).json()
    assert sent["text"] == "Hi Alice"
    assert sent["mine"] is True
    assert bob.post("/api/messages/alice", json={"text": "How are you?"}).status_code == 201

    summaries = alice.get("/api/messages").json()
    assert len(summaries) == 1
    assert summaries[0]["user"]["username"] == "bob"
    assert summaries[0]["last_message"] == "How are you?"
    assert summaries[0]["last_from_me"] is False
    assert summaries[0]["unread"] == 2
    thread = alice.get("/api/messages/bob").json()
    assert [message["mine"] for message in thread["messages"]] == [False, False]
    last_seen = thread["messages"][-1]["id"]
    next_message = bob.post("/api/messages/alice", json={"text": "Still unread"}).json()
    assert alice.post("/api/messages/bob/read").status_code == 422
    for _ in range(2):
        assert alice.post("/api/messages/bob/read", json={"through_id": last_seen}).status_code == 204
        assert alice.get("/api/messages").json()[0]["unread"] == 1
    delta = alice.get("/api/messages/bob", params={"after": last_seen}).json()
    assert [message["id"] for message in delta["messages"]] == [next_message["id"]]
    assert alice.post("/api/messages/bob/read", json={"through_id": next_message["id"]}).status_code == 204
    assert alice.get("/api/messages").json()[0]["unread"] == 0
    assert bob.get("/api/messages").json()[0]["unread"] == 0

    privacy = {"dm_privacy": "nobody", "friend_request_privacy": "everyone"}
    assert alice.patch("/api/me/privacy", json=privacy).status_code == 200
    assert bob.get("/api/messages/alice").json()["can_send"] is False
    assert bob.post("/api/messages/alice", json={"text": "Blocked"}).status_code == 403

    privacy["dm_privacy"] = "friends_of_friends"
    alice.patch("/api/me/privacy", json=privacy)
    assert bob.post("/api/messages/alice", json={"text": "Not a friend"}).status_code == 403
    bob.put("/api/users/alice/friend")
    alice.put("/api/users/bob/friend")
    assert bob.post("/api/messages/alice", json={"text": "Friends now"}).status_code == 201

    assert alice.request("DELETE", "/api/me", json={"current_password": PASSWORD}).status_code == 204
    assert bob.get("/api/messages").json() == []


def test_message_history_and_new_messages_use_bounded_pages(clients):
    _, new_client = clients
    alice, bob = new_client(), new_client()
    register(alice, "alice")
    register(bob, "bob")
    path = "/api/messages/bob"
    ids = []
    for number in range(103):
        sent = bob.post("/api/messages/alice", json={"text": f"Message {number}"})
        assert sent.status_code == 201
        ids.append(sent.json()["id"])

    latest = alice.get(path).json()
    assert latest["has_more"] is True
    assert [message["id"] for message in latest["messages"]] == ids[53:]
    older = alice.get(path, params={"before": ids[53]}).json()
    assert older["has_more"] is True
    assert [message["id"] for message in older["messages"]] == ids[3:53]
    oldest = alice.get(path, params={"before": ids[3]}).json()
    assert oldest["has_more"] is False
    assert [message["id"] for message in oldest["messages"]] == ids[:3]

    new = alice.get(path, params={"after": ids[0]}).json()
    assert new["has_more"] is True
    assert [message["id"] for message in new["messages"]] == ids[1:51]
    new = alice.get(path, params={"after": ids[50]}).json()
    assert new["has_more"] is True
    assert [message["id"] for message in new["messages"]] == ids[51:101]
    new = alice.get(path, params={"after": ids[100]}).json()
    assert new["has_more"] is False
    assert [message["id"] for message in new["messages"]] == ids[101:]
    assert alice.get(path, params={"after": ids[-1]}).json()["messages"] == []
    assert alice.get(path, params={"before": ids[-1], "after": ids[0]}).status_code == 422
