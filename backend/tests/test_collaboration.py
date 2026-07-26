"""Project ownership + collaborator role tests.

Uses the lightweight chat `DELETE .../chat` endpoint as the "write action"
probe (it's gated by the same `require_project_role("write")` dependency as
upload/chat-stream, but doesn't trigger the Excel->PPTX pipeline or need
DB_SAVE), so these tests stay fast and only exercise permission logic.
"""

import uuid

PASSWORD = "password123"


def _uname(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


async def _signed_up(client_factory, prefix):
    client = await client_factory()
    username = _uname(prefix)
    resp = await client.post(
        "/api/v1/auth/signup",
        json={"username": username, "email": f"{username}@example.com", "password": PASSWORD},
    )
    assert resp.status_code == 201
    return client, username


async def test_creator_becomes_owner(client_factory):
    owner, _ = await _signed_up(client_factory, "owner")
    resp = await owner.post("/api/v1/projects", json={"name": _uname("Proj")})
    assert resp.status_code == 201
    assert resp.json()["viewer_role"] == "owner"


async def test_non_member_gets_404_not_403(client_factory):
    owner, _ = await _signed_up(client_factory, "owner")
    outsider, _ = await _signed_up(client_factory, "outsider")

    resp = await owner.post("/api/v1/projects", json={"name": _uname("Proj")})
    slug = resp.json()["slug"]

    resp = await outsider.get(f"/api/v1/projects/{slug}")
    assert resp.status_code == 404


async def test_read_collaborator_can_view_but_not_write(client_factory):
    owner, _ = await _signed_up(client_factory, "owner")
    collaborator, collab_username = await _signed_up(client_factory, "collab")

    resp = await owner.post("/api/v1/projects", json={"name": _uname("Proj")})
    slug = resp.json()["slug"]

    resp = await owner.post(
        f"/api/v1/projects/{slug}/collaborators",
        json={"username": collab_username, "role": "read"},
    )
    assert resp.status_code == 201

    resp = await collaborator.get(f"/api/v1/projects/{slug}")
    assert resp.status_code == 200
    assert resp.json()["viewer_role"] == "read"

    resp = await collaborator.delete(f"/api/v1/projects/{slug}/chat")
    assert resp.status_code == 403


async def test_write_collaborator_can_perform_write_action(client_factory):
    owner, _ = await _signed_up(client_factory, "owner")
    collaborator, collab_username = await _signed_up(client_factory, "collab")

    resp = await owner.post("/api/v1/projects", json={"name": _uname("Proj")})
    slug = resp.json()["slug"]

    resp = await owner.post(
        f"/api/v1/projects/{slug}/collaborators",
        json={"username": collab_username, "role": "write"},
    )
    assert resp.status_code == 201

    resp = await collaborator.delete(f"/api/v1/projects/{slug}/chat")
    assert resp.status_code == 200


async def test_only_owner_can_manage_collaborators(client_factory):
    owner, _ = await _signed_up(client_factory, "owner")
    collaborator, collab_username = await _signed_up(client_factory, "collab")
    other, other_username = await _signed_up(client_factory, "other")

    resp = await owner.post("/api/v1/projects", json={"name": _uname("Proj")})
    slug = resp.json()["slug"]

    await owner.post(
        f"/api/v1/projects/{slug}/collaborators",
        json={"username": collab_username, "role": "write"},
    )

    # A write collaborator still can't add/remove other collaborators.
    resp = await collaborator.post(
        f"/api/v1/projects/{slug}/collaborators",
        json={"username": other_username, "role": "read"},
    )
    assert resp.status_code == 403


async def test_invite_unknown_username_rejected(client_factory):
    owner, _ = await _signed_up(client_factory, "owner")
    resp = await owner.post("/api/v1/projects", json={"name": _uname("Proj")})
    slug = resp.json()["slug"]

    resp = await owner.post(
        f"/api/v1/projects/{slug}/collaborators",
        json={"username": "no-such-user-xyz", "role": "read"},
    )
    assert resp.status_code == 422


async def test_list_and_remove_collaborator(client_factory):
    owner, _ = await _signed_up(client_factory, "owner")
    collaborator, collab_username = await _signed_up(client_factory, "collab")

    resp = await owner.post("/api/v1/projects", json={"name": _uname("Proj")})
    slug = resp.json()["slug"]

    resp = await owner.post(
        f"/api/v1/projects/{slug}/collaborators",
        json={"username": collab_username, "role": "read"},
    )
    user_id = resp.json()[0]["user_id"]

    resp = await owner.get(f"/api/v1/projects/{slug}/collaborators")
    assert resp.status_code == 200
    assert len(resp.json()) == 1

    resp = await owner.delete(f"/api/v1/projects/{slug}/collaborators/{user_id}")
    assert resp.status_code == 200
    assert resp.json() == []

    # Removed collaborator loses access entirely.
    resp = await collaborator.get(f"/api/v1/projects/{slug}")
    assert resp.status_code == 404
