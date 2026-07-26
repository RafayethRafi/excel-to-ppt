"""Project endpoints — a project is a folder under STORAGE_DIR.

Each project has an owner (its creator) and optional collaborators granted
read (view only) or write (upload + edit-chat) access. `viewer_role` on the
responses tells the frontend which role the caller has, so it can gate UI
without a second call.
"""

from fastapi import APIRouter, BackgroundTasks, Depends

from xl2pptx.api.v1.schemas.auth import CollaboratorIn, UserOut
from xl2pptx.api.v1.schemas.project import ProjectCreate, ProjectOut
from xl2pptx.core.deps import get_current_user, require_project_owner, require_project_role
from xl2pptx.core.exceptions import ValidationError
from xl2pptx.db.crud.user import crud_user
from xl2pptx.db.models.user import User
from xl2pptx.db.session import get_async_db
from xl2pptx.services import email_service, graph_service
from xl2pptx.storage import repository
from xl2pptx.storage.manifests import Collaborator, ProjectManifest
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter()


def _to_out(project: ProjectManifest, user_id: str) -> ProjectOut:
    return ProjectOut(**project.model_dump(), viewer_role=project.role_for(user_id))


@router.post("", response_model=ProjectOut, status_code=201)
async def create_project(payload: ProjectCreate, current_user: User = Depends(get_current_user)):
    """Create a project (creates its folder + project.json); the caller becomes owner."""
    project = repository.create_project(
        payload.name, payload.description, str(current_user.id), current_user.username
    )
    return _to_out(project, str(current_user.id))


@router.get("", response_model=list[ProjectOut])
async def list_projects(current_user: User = Depends(get_current_user)):
    """Projects the caller owns or collaborates on."""
    projects = repository.list_projects(str(current_user.id))
    return [_to_out(p, str(current_user.id)) for p in projects]


@router.get("/{slug}", response_model=ProjectOut)
async def get_project(
    slug: str, current_user: User = Depends(get_current_user),
    project: ProjectManifest = Depends(require_project_role("read")),
):
    return _to_out(project, str(current_user.id))


@router.get("/{slug}/graph")
async def get_project_graph(slug: str, project: ProjectManifest = Depends(require_project_role("read"))):
    """Nested project → file → version → insight/chart/edit tree for the graph explorer."""
    return graph_service.build_project_graph(project.slug)


# Collaborators -----------------------------------------------------------------

@router.get("/{slug}/collaborators", response_model=list[Collaborator])
async def list_collaborators(
    slug: str, project: ProjectManifest = Depends(require_project_role("read"))
):
    return project.collaborators


@router.get("/{slug}/collaborators/available", response_model=list[UserOut])
async def list_available_collaborators(
    slug: str,
    project: ProjectManifest = Depends(require_project_owner),
    db: AsyncSession = Depends(get_async_db),
):
    """Existing users not already on the project — populates the invite dropdown."""
    already = {project.owner_id} | {c.user_id for c in project.collaborators}
    users = await crud_user.list_all(db)
    return [
        UserOut(id=str(u.id), username=u.username) for u in users if str(u.id) not in already
    ]


@router.post("/{slug}/collaborators", response_model=list[Collaborator], status_code=201)
async def add_collaborator(
    slug: str,
    payload: CollaboratorIn,
    background: BackgroundTasks,
    project: ProjectManifest = Depends(require_project_owner),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_db),
):
    """Grant an existing user access to the project (owner-only)."""
    username = payload.username.strip()
    user = await crud_user.get_by_username(db, username)
    if user is None:
        raise ValidationError(
            f"No user with username '{username}' — they need to sign up first.",
            {"username": username},
        )
    updated = repository.add_collaborator(slug, str(user.id), user.username, payload.role)
    if user.email:
        background.add_task(
            email_service.send_email,
            user.email,
            f"You've been added to {project.name} on xl2pptx",
            email_service.collaborator_invite_html(
                project.name, current_user.username, payload.role
            ),
        )
    return updated.collaborators


@router.delete("/{slug}/collaborators/{user_id}", response_model=list[Collaborator])
async def remove_collaborator(
    slug: str, user_id: str, project: ProjectManifest = Depends(require_project_owner)
):
    updated = repository.remove_collaborator(slug, user_id)
    return updated.collaborators
