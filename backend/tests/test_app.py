import pytest
from fastapi.testclient import TestClient

from app.auth import Accounts
from app.main import create_app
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
            Accounts(db).create(SignUp(username="owner", display_name="Owner", password=PASSWORD), owner=True)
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
    assert [role["name"] for role in listed] == ["Lead", "Spare", "Member", "@everyone"]
    everyone = listed[-1]
    patch = {"name": "@everyone", "color": "#aaaaaa", "permissions": ["reply"]}
    assert lead.patch(f"/api/admin/roles/{everyone['id']}", json=patch).status_code == 403
    assert owner.patch(f"/api/admin/roles/{everyone['id']}", json=patch).status_code == 200
    assert owner.delete(f"/api/admin/roles/{everyone['id']}").status_code == 403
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
