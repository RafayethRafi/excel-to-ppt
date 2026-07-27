"""The ONLY writer of manifests + source bytes.

Version creation is serialized per file by an asyncio lock so concurrent
uploads of the same logical file can't race on version numbers. Reads are
lock-free (manifest writes are atomic). Endpoints stay thin — 404/validation
decisions live here as core exceptions.
"""

import asyncio
from pathlib import Path

from pydantic import BaseModel

from xl2pptx.core.config import settings
from xl2pptx.core.constants.file_types import SUPPORTED_EXTENSIONS, ext_of
from xl2pptx.core.exceptions import (
    FileTooLargeError,
    InvalidFileTypeError,
    NotFoundError,
    ValidationError,
)
from xl2pptx.storage import paths
from xl2pptx.storage.manifests import (
    Collaborator,
    FileManifest,
    ProjectManifest,
    VersionEntry,
    read_file_manifest,
    read_project_manifest,
    utc_now_iso,
    write_json,
)
from xl2pptx.utils.checksum import sha256_hex

# One lock per (project, file_key) — serializes version creation per file.
_locks: dict[tuple[str, str], asyncio.Lock] = {}


def _lock_for(project_slug: str, file_key: str) -> asyncio.Lock:
    return _locks.setdefault((project_slug, file_key), asyncio.Lock())


class IngestResult(BaseModel):
    file: FileManifest
    version: VersionEntry
    is_new_version: bool  # False when identical bytes were re-uploaded (deduped)


# Projects --------------------------------------------------------------------

def create_project(
    name: str, description: str | None, owner_id: str, owner_username: str
) -> ProjectManifest:
    """Create a project folder + project.json. The slug is derived from the name."""
    slug = paths.slugify(name)
    manifest_path = paths.project_manifest_path(slug)
    if manifest_path.exists():
        raise ValidationError(f"Project already exists: {slug}", {"slug": slug})
    project = ProjectManifest(
        slug=slug,
        name=name.strip(),
        description=description,
        owner_id=owner_id,
        owner_username=owner_username,
    )
    write_json(manifest_path, project)
    return project


def get_project(slug: str) -> ProjectManifest:
    project = read_project_manifest(paths.project_manifest_path(slug))
    if project is None:
        raise NotFoundError("Project", slug)
    return project


def list_projects(user_id: str) -> list[ProjectManifest]:
    """Projects the user owns or collaborates on."""
    root = paths.storage_root()
    if not root.exists():
        return []
    projects = [
        p for d in sorted(root.iterdir()) if d.is_dir()
        if (p := read_project_manifest(d / "project.json")) is not None
        and p.role_for(user_id) is not None
    ]
    return sorted(projects, key=lambda p: p.updated_at, reverse=True)


def _touch_project(slug: str) -> None:
    project = read_project_manifest(paths.project_manifest_path(slug))
    if project is not None:
        project.updated_at = utc_now_iso()
        write_json(paths.project_manifest_path(slug), project)


# Collaborators -----------------------------------------------------------------

def list_collaborators(slug: str) -> list[Collaborator]:
    return get_project(slug).collaborators


def add_collaborator(
    slug: str, user_id: str, username: str, role: str
) -> ProjectManifest:
    """Grant an existing user read/write access to a project (owner-only action)."""
    project = get_project(slug)
    if user_id == project.owner_id:
        raise ValidationError("The project owner already has full access.")
    others = [c for c in project.collaborators if c.user_id != user_id]
    others.append(Collaborator(user_id=user_id, username=username, role=role))
    project.collaborators = others
    project.updated_at = utc_now_iso()
    write_json(paths.project_manifest_path(slug), project)
    return project


def remove_collaborator(slug: str, user_id: str) -> ProjectManifest:
    project = get_project(slug)
    remaining = [c for c in project.collaborators if c.user_id != user_id]
    if len(remaining) == len(project.collaborators):
        raise NotFoundError("Collaborator", user_id)
    project.collaborators = remaining
    project.updated_at = utc_now_iso()
    write_json(paths.project_manifest_path(slug), project)
    return project


# Files -----------------------------------------------------------------------

def get_file(project_slug: str, file_key: str) -> FileManifest:
    manifest = read_file_manifest(paths.file_manifest_path(project_slug, file_key))
    if manifest is None:
        raise NotFoundError("File", file_key)
    return manifest


def list_files(project_slug: str) -> list[FileManifest]:
    get_project(project_slug)  # 404 if the project doesn't exist
    files_dir = paths.project_dir(project_slug) / "files"
    if not files_dir.exists():
        return []
    manifests = [
        m for d in sorted(files_dir.iterdir()) if d.is_dir()
        if (m := read_file_manifest(d / "file.json")) is not None
    ]
    return sorted(manifests, key=lambda m: m.updated_at, reverse=True)


# Ingest ----------------------------------------------------------------------

async def ingest_upload(
    project_slug: str,
    filename: str,
    data: bytes,
    *,
    user_id: str | None = None,
    username: str | None = None,
) -> IngestResult:
    """Save an upload as v1 (new file) or v(N+1) (same name slug).

    Identical bytes as the latest version → dedupe: no new version, no pipeline
    (is_new_version=False). Known gap: this also means a `failed` version can't
    be reprocessed by re-uploading the same bytes.

    `user_id`/`username` attribute the version to whoever uploaded it (both
    optional so a caller without an authenticated identity still works).
    """
    get_project(project_slug)  # 404 if the project doesn't exist

    ext = ext_of(filename)
    if ext not in SUPPORTED_EXTENSIONS:
        raise InvalidFileTypeError()
    if len(data) > settings.MAX_UPLOAD_MB * 1024 * 1024:
        raise FileTooLargeError(settings.MAX_UPLOAD_MB)

    file_type = SUPPORTED_EXTENSIONS[ext]
    file_key = paths.file_key_for(filename)
    checksum = sha256_hex(data)

    async with _lock_for(project_slug, file_key):
        manifest_path = paths.file_manifest_path(project_slug, file_key)
        manifest = read_file_manifest(manifest_path)
        if manifest is None:
            manifest = FileManifest(
                file_key=file_key,
                display_name=Path(filename).stem,
                file_type=file_type,
            )

        # Dedupe: same bytes as the latest version → nothing to do.
        latest = manifest.version(manifest.latest_version)
        if latest is not None and latest.checksum == checksum:
            return IngestResult(file=manifest, version=latest, is_new_version=False)

        version = manifest.latest_version + 1
        src = paths.source_path(project_slug, file_key, version, filename)
        src.parent.mkdir(parents=True, exist_ok=True)
        src.write_bytes(data)

        entry = VersionEntry(
            version=version,
            original_filename=filename,
            file_type=file_type,
            checksum=checksum,
            size_bytes=len(data),
            uploaded_by_user_id=user_id,
            uploaded_by_username=username,
        )
        manifest.versions.append(entry)
        manifest.latest_version = version
        manifest.updated_at = utc_now_iso()
        write_json(manifest_path, manifest)

    _touch_project(project_slug)
    return IngestResult(file=manifest, version=entry, is_new_version=True)


# Version updates (called by the pipeline) ------------------------------------

def _update_version(
    project_slug: str, file_key: str, version: int
) -> tuple[FileManifest, VersionEntry]:
    manifest = get_file(project_slug, file_key)
    entry = manifest.version(version)
    if entry is None:
        raise NotFoundError("Version", f"{file_key}/v{version}")
    return manifest, entry


def _save(project_slug: str, file_key: str, manifest: FileManifest) -> None:
    manifest.updated_at = utc_now_iso()
    write_json(paths.file_manifest_path(project_slug, file_key), manifest)


def set_version_status(
    project_slug: str, file_key: str, version: int, *, status: str, error: str | None = None
) -> None:
    """Record pipeline progress on the version entry (the frontend polls this)."""
    manifest, entry = _update_version(project_slug, file_key, version)
    entry.status = status
    entry.error = error
    _save(project_slug, file_key, manifest)


def mark_artifact(project_slug: str, file_key: str, version: int, *, artifact: str) -> None:
    """Record that an artifact (snapshot | analysis | changes | deck) was written."""
    manifest, entry = _update_version(project_slug, file_key, version)
    if artifact not in entry.artifacts:
        entry.artifacts.append(artifact)
    if artifact == "changes":
        entry.has_changes = True
    _save(project_slug, file_key, manifest)
