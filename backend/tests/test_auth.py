"""Auth endpoint tests: signup/login/logout/me, forgot/reset password, and
that a previously-open endpoint (GET /projects) now requires a session."""

import uuid

from xl2pptx.core.security import create_password_reset_token

PASSWORD = "password123"


def _uname(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def _signup_payload(username: str, password: str = PASSWORD) -> dict:
    return {"username": username, "email": f"{username}@example.com", "password": password}


async def test_signup_creates_user_and_sets_session(client):
    username = _uname("signup")
    resp = await client.post("/api/v1/auth/signup", json=_signup_payload(username))
    assert resp.status_code == 201
    assert resp.json()["username"] == username

    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["username"] == username


async def test_signup_duplicate_username_rejected(client):
    username = _uname("dupe")
    await client.post("/api/v1/auth/signup", json=_signup_payload(username))
    resp = await client.post("/api/v1/auth/signup", json=_signup_payload(username))
    assert resp.status_code == 422


async def test_signup_duplicate_email_rejected(client, client_factory):
    username = _uname("dupemail")
    payload = _signup_payload(username)
    await client.post("/api/v1/auth/signup", json=payload)

    other = await client_factory()
    resp = await other.post(
        "/api/v1/auth/signup",
        json={**payload, "username": _uname("dupemail2")},
    )
    assert resp.status_code == 422


async def test_login_wrong_password_rejected(client):
    username = _uname("login")
    await client.post("/api/v1/auth/signup", json=_signup_payload(username))
    await client.post("/api/v1/auth/logout")
    resp = await client.post(
        "/api/v1/auth/login", json={"username": username, "password": "wrong-password"}
    )
    assert resp.status_code == 401


async def test_login_correct_password_sets_session(client):
    username = _uname("login-ok")
    await client.post("/api/v1/auth/signup", json=_signup_payload(username))
    await client.post("/api/v1/auth/logout")
    resp = await client.post(
        "/api/v1/auth/login", json={"username": username, "password": PASSWORD}
    )
    assert resp.status_code == 200
    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["username"] == username


async def test_logout_clears_session(client):
    username = _uname("logout")
    await client.post("/api/v1/auth/signup", json=_signup_payload(username))
    resp = await client.post("/api/v1/auth/logout")
    assert resp.status_code == 200
    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 401


async def test_me_requires_session(client):
    resp = await client.get("/api/v1/auth/me")
    assert resp.status_code == 401


async def test_projects_endpoint_requires_session(client):
    resp = await client.get("/api/v1/projects")
    assert resp.status_code == 401

    username = _uname("projauth")
    await client.post("/api/v1/auth/signup", json=_signup_payload(username))
    resp = await client.get("/api/v1/projects")
    assert resp.status_code == 200


async def test_forgot_password_generic_response_for_known_and_unknown_email(client):
    username = _uname("forgot")
    payload = _signup_payload(username)
    await client.post("/api/v1/auth/signup", json=payload)

    known = await client.post("/api/v1/auth/forgot-password", json={"email": payload["email"]})
    unknown = await client.post(
        "/api/v1/auth/forgot-password", json={"email": "no-such-account@example.com"}
    )
    assert known.status_code == 200
    assert unknown.status_code == 200
    assert known.json() == unknown.json()


async def test_reset_password_round_trip_and_invalidates_old_session(client):
    username = _uname("reset")
    payload = _signup_payload(username)
    signup_resp = await client.post("/api/v1/auth/signup", json=payload)
    user_id = signup_resp.json()["id"]

    # Old session (from signup) should still work before the reset.
    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 200

    # Mint a reset token directly — there's no real inbox to read in a test.
    token = create_password_reset_token(uuid.UUID(user_id), token_version=0)
    new_password = "a-new-password-456"
    resp = await client.post(
        "/api/v1/auth/reset-password", json={"token": token, "new_password": new_password}
    )
    assert resp.status_code == 200

    # The pre-reset session cookie is now invalid (token_version bumped).
    me_after = await client.get("/api/v1/auth/me")
    assert me_after.status_code == 401

    # But logging in with the new password works.
    login = await client.post(
        "/api/v1/auth/login", json={"username": username, "password": new_password}
    )
    assert login.status_code == 200

    # The old password no longer works.
    await client.post("/api/v1/auth/logout")
    old_login = await client.post(
        "/api/v1/auth/login", json={"username": username, "password": PASSWORD}
    )
    assert old_login.status_code == 401


async def test_reset_password_token_is_single_use(client):
    username = _uname("resetreuse")
    payload = _signup_payload(username)
    signup_resp = await client.post("/api/v1/auth/signup", json=payload)
    user_id = signup_resp.json()["id"]

    token = create_password_reset_token(uuid.UUID(user_id), token_version=0)
    first = await client.post(
        "/api/v1/auth/reset-password", json={"token": token, "new_password": "first-new-pass1"}
    )
    assert first.status_code == 200

    second = await client.post(
        "/api/v1/auth/reset-password", json={"token": token, "new_password": "second-new-pass2"}
    )
    assert second.status_code == 401
