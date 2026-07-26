"""Request schemas for the API (responses reuse the storage manifest models)."""

from typing import Literal, Optional

from pydantic import BaseModel, Field

from xl2pptx.storage.manifests import FileManifest, ProjectManifest, VersionEntry


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, description="Display name; the slug is derived from it.")
    description: Optional[str] = None


class ProjectOut(ProjectManifest):
    """ProjectManifest + the caller's access level (computed per-request, not stored)."""

    viewer_role: Optional[Literal["owner", "read", "write"]] = None


class UploadResponse(BaseModel):
    file: FileManifest
    version: VersionEntry
    is_new_version: bool  # False when identical bytes were re-uploaded (deduped)
