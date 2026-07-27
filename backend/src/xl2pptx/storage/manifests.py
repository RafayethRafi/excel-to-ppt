"""Pydantic manifest models + atomic JSON read/write.

All manifests are Pydantic → atomic JSON (write to a temp file in the same
directory, then `os.replace`). The models mirror the parked
`supabase/migrations/` schema so a DB can be reintroduced later without
reshaping (project ≈ projects, FileManifest ≈ source_files,
VersionEntry ≈ file_versions + conversions.status).
"""

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# Models ----------------------------------------------------------------------

class VersionEntry(BaseModel):
    """One physical upload of a file (the change-tracking spine)."""

    version: int
    original_filename: str
    file_type: str                          # xlsx | xls | csv
    checksum: str                           # sha256 of the raw bytes (dedupe)
    size_bytes: int
    status: str = "pending"                 # pending | processing | completed | failed
    error: Optional[str] = None             # set when status == failed
    artifacts: list[str] = Field(default_factory=list)  # snapshot | analysis | changes | deck
    has_changes: bool = False               # True once changes.json exists (v>=2)
    created_at: str = Field(default_factory=utc_now_iso)
    uploaded_by_user_id: Optional[str] = None    # None for versions predating this field
    uploaded_by_username: Optional[str] = None   # denormalized for display, no DB join needed


class FileManifest(BaseModel):
    """A logical uploaded spreadsheet and all of its versions (file.json)."""

    file_key: str                           # slug(filename stem) — the identity
    display_name: str                       # human-facing name (stem of first upload)
    file_type: str                          # xlsx | xls | csv
    latest_version: int = 0
    versions: list[VersionEntry] = Field(default_factory=list)
    created_at: str = Field(default_factory=utc_now_iso)
    updated_at: str = Field(default_factory=utc_now_iso)

    def version(self, n: int) -> Optional[VersionEntry]:
        """The entry for version n, or None."""
        for entry in self.versions:
            if entry.version == n:
                return entry
        return None


class Collaborator(BaseModel):
    """A non-owner user granted access to a project."""

    user_id: str
    username: str
    role: Literal["read", "write"]


class ProjectManifest(BaseModel):
    """A project — a folder under STORAGE_DIR (project.json)."""

    slug: str
    name: str
    description: Optional[str] = None
    owner_id: str
    owner_username: str                     # denormalized for display, no DB join needed
    collaborators: list[Collaborator] = Field(default_factory=list)
    created_at: str = Field(default_factory=utc_now_iso)
    updated_at: str = Field(default_factory=utc_now_iso)

    def role_for(self, user_id: str) -> Optional[Literal["owner", "read", "write"]]:
        """The caller's access level, or None if they're not a member."""
        if user_id == self.owner_id:
            return "owner"
        for collaborator in self.collaborators:
            if collaborator.user_id == user_id:
                return collaborator.role
        return None


# Atomic JSON I/O -------------------------------------------------------------

def read_json(path: Path) -> Any:
    """Parse a JSON file (raises if missing/invalid — caller decides the 404)."""
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_data(path: Path, data: Any) -> None:
    """Atomically write JSON-serializable data (non-JSON types via str)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, default=str), encoding="utf-8")
    os.replace(tmp, path)


def write_json(path: Path, data: Any) -> None:
    """Atomically write a Pydantic model (or plain data) as JSON."""
    if isinstance(data, BaseModel):
        data = data.model_dump(mode="json")
    write_data(path, data)


def read_file_manifest(path: Path) -> Optional[FileManifest]:
    """Load file.json, or None if it doesn't exist."""
    if not path.exists():
        return None
    return FileManifest.model_validate(read_json(path))


def read_project_manifest(path: Path) -> Optional[ProjectManifest]:
    """Load project.json, or None if it doesn't exist."""
    if not path.exists():
        return None
    return ProjectManifest.model_validate(read_json(path))
