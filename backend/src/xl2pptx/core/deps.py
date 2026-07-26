"""Request-scoped auth/authz dependencies.

`get_current_user` reads the session cookie (JWT) and loads the DB-backed
user. `require_project_role`/`require_project_owner` additionally resolve the
project (a filesystem manifest, not a DB row — see `storage/manifests.py`)
and check the caller's membership. A caller with no role at all gets a 404
(hides project existence); a member whose role is too low for the action
gets a 403.
"""

from typing import Literal
from uuid import UUID

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from xl2pptx.core.config import settings
from xl2pptx.core.exceptions import AuthenticationError, AuthorizationError, NotFoundError
from xl2pptx.core.security import decode_access_token
from xl2pptx.db.crud.user import crud_user
from xl2pptx.db.models.user import User
from xl2pptx.db.session import get_async_db
from xl2pptx.storage import repository
from xl2pptx.storage.manifests import ProjectManifest


async def get_current_user(
    request: Request, db: AsyncSession = Depends(get_async_db)
) -> User:
    token = request.cookies.get(settings.COOKIE_NAME)
    if not token:
        raise AuthenticationError("Not logged in")
    payload = decode_access_token(token)
    try:
        user_id = UUID(payload["sub"])
    except (KeyError, ValueError) as exc:
        raise AuthenticationError("Invalid session") from exc
    user = await crud_user.get_by_id(db, user_id)
    if user is None or not user.is_active:
        raise AuthenticationError("Invalid session")
    # A password reset bumps token_version, invalidating sessions issued
    # before the reset (the old cookie's JWT still carries the old version).
    if payload.get("token_version") != user.token_version:
        raise AuthenticationError("Session expired — please log in again")
    return user


def require_project_role(min_role: Literal["read", "write"]):
    """Dependency factory: 404 if the caller isn't a project member, 403 if
    their role is too low for the action. Returns the resolved project."""

    async def _dependency(
        slug: str, current_user: User = Depends(get_current_user)
    ) -> ProjectManifest:
        project = repository.get_project(slug)  # 404 if the project doesn't exist at all
        role = project.role_for(str(current_user.id))
        if role is None:
            raise NotFoundError("Project", slug)
        if min_role == "write" and role == "read":
            raise AuthorizationError("Write access to this project is required")
        return project

    return _dependency


async def require_project_owner(
    slug: str, current_user: User = Depends(get_current_user)
) -> ProjectManifest:
    """Only the project owner may pass — used to gate collaborator management."""
    project = repository.get_project(slug)
    role = project.role_for(str(current_user.id))
    if role is None:
        raise NotFoundError("Project", slug)
    if role != "owner":
        raise AuthorizationError("Only the project owner can do this")
    return project
