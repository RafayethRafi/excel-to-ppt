"""Project endpoints — a project is a folder under STORAGE_DIR."""

from fastapi import APIRouter

from xl2pptx.api.v1.schemas.project import ProjectCreate
from xl2pptx.storage import repository
from xl2pptx.storage.manifests import ProjectManifest

router = APIRouter()


@router.post("", response_model=ProjectManifest, status_code=201)
async def create_project(payload: ProjectCreate):
    """Create a project (creates its folder + project.json)."""
    return repository.create_project(payload.name, payload.description)


@router.get("", response_model=list[ProjectManifest])
async def list_projects():
    return repository.list_projects()


@router.get("/{slug}", response_model=ProjectManifest)
async def get_project(slug: str):
    return repository.get_project(slug)
