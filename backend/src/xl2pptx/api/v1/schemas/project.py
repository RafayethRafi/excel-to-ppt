"""Request schemas for the API (responses reuse the storage manifest models)."""

from typing import Optional

from pydantic import BaseModel, Field

from xl2pptx.storage.manifests import FileManifest, VersionEntry


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, description="Display name; the slug is derived from it.")
    description: Optional[str] = None


class UploadResponse(BaseModel):
    file: FileManifest
    version: VersionEntry
    is_new_version: bool  # False when identical bytes were re-uploaded (deduped)
