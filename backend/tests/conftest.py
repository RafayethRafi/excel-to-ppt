"""Pytest fixtures.

`ASGITransport` below exercises the app directly and does NOT run its
`lifespan` (so `main.py`'s Postgres bootstrap never fires for tests) — the
session-scoped `_init_db` fixture below creates the ORM tables (users,
chat_messages) directly instead. This requires a reachable local Postgres,
same as running the app for real (see backend/README.md).
"""

import contextlib

import pytest
from httpx import ASGITransport, AsyncClient

from xl2pptx.core.config import settings
from xl2pptx.db.init_db import check_and_create_db, init_models
from xl2pptx.main import app


@pytest.fixture(scope="session", autouse=True)
async def _init_db():
    await check_and_create_db()
    await init_models()


@pytest.fixture(autouse=True)
def _isolate_storage(tmp_path, monkeypatch):
    """Project/file storage is a real folder tree — keep each test's writes
    confined to a tmp dir instead of the real STORAGE_DIR."""
    monkeypatch.setattr(settings, "STORAGE_DIR", tmp_path)


@pytest.fixture(autouse=True)
def _disable_email(monkeypatch):
    """`.env` may hold a real Brevo API key for local dev — never let tests
    send live email. Clearing BREVO_API_KEY makes `settings.email_enabled`
    False, so `email_service.send_email` logs and no-ops instead of sending."""
    monkeypatch.setattr(settings, "BREVO_API_KEY", "")


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.fixture
async def client_factory():
    """Create multiple independent sessions (separate cookie jars) in one test
    — needed to exercise owner/collaborator interactions between two users."""
    async with contextlib.AsyncExitStack() as stack:

        async def _make() -> AsyncClient:
            transport = ASGITransport(app=app)
            c = AsyncClient(transport=transport, base_url="http://test")
            await stack.enter_async_context(c)
            return c

        yield _make
