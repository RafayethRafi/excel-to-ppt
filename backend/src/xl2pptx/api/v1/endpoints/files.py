"""File + version endpoints.

Upload a spreadsheet → it's saved as the next version of its file (matched by
filename slug) → the analyze→deck pipeline runs in the background. Poll the file
manifest for per-version status; fetch analysis/changes JSON and the deck.
"""

from fastapi import APIRouter, BackgroundTasks, Depends, File, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse

from xl2pptx.api.v1.schemas.direct_edit import DirectStyleEditRequest
from xl2pptx.api.v1.schemas.project import UploadResponse
from xl2pptx.core.constants.file_types import MIME_TYPES, PPTX_MIME
from xl2pptx.core.deps import get_current_user, require_project_role
from xl2pptx.core.exceptions import NotFoundError
from xl2pptx.db.models.user import User
from xl2pptx.services import (
    direct_edit_service,
    edit_history_service,
    graph_service,
    preview_service,
    report_service,
)
from xl2pptx.storage import paths, repository
from xl2pptx.storage.manifests import FileManifest, ProjectManifest, read_json
from xl2pptx.llm.workflows.deck_workflow import graph

router = APIRouter()

_read = require_project_role("read")
_write = require_project_role("write")


def _version_or_404(slug: str, file_key: str, version: int):
    """The version entry, or 404 (also 404s the file)."""
    manifest = repository.get_file(slug, file_key)
    entry = manifest.version(version)
    if entry is None:
        raise NotFoundError("Version", f"{file_key}/v{version}")
    return manifest, entry


@router.post("/{slug}/files", response_model=UploadResponse, status_code=201)
async def upload_file(
    slug: str,
    background: BackgroundTasks,
    file: UploadFile = File(...),
    _project: ProjectManifest = Depends(_write),
    current_user: User = Depends(get_current_user),
):
    """Ingest an upload as v1 (new file) or v(N+1) (same name) and kick off the pipeline."""
    data = await file.read()
    result = await repository.ingest_upload(
        slug, file.filename or "upload", data,
        user_id=str(current_user.id), username=current_user.username,
    )
    if result.is_new_version:
        background.add_task(
            graph.run_pipeline, slug, result.file.file_key, result.version.version
        )
    return UploadResponse(
        file=result.file, version=result.version, is_new_version=result.is_new_version
    )


@router.get("/{slug}/files", response_model=list[FileManifest])
async def list_files(slug: str, _project: ProjectManifest = Depends(_read)):
    return repository.list_files(slug)


@router.get("/{slug}/files/{file_key}", response_model=FileManifest)
async def get_file(slug: str, file_key: str, _project: ProjectManifest = Depends(_read)):
    return repository.get_file(slug, file_key)


def _artifact_or_404(slug: str, file_key: str, version: int, name: str):
    repository.get_file(slug, file_key)  # 404 if the file doesn't exist
    path = paths.artifact_path(slug, file_key, version, name)
    if not path.exists():
        raise NotFoundError("Artifact", f"{file_key}/v{version}/{name}")
    return path


@router.get("/{slug}/files/{file_key}/versions/{version}/analysis")
async def get_analysis(
    slug: str, file_key: str, version: int, _project: ProjectManifest = Depends(_read)
):
    return JSONResponse(read_json(_artifact_or_404(slug, file_key, version, "analysis.json")))


@router.get("/{slug}/files/{file_key}/versions/{version}/changes")
async def get_changes(
    slug: str, file_key: str, version: int, _project: ProjectManifest = Depends(_read)
):
    return JSONResponse(read_json(_artifact_or_404(slug, file_key, version, "changes.json")))


@router.get("/{slug}/files/{file_key}/versions/{version}/snapshot")
async def get_snapshot(
    slug: str, file_key: str, version: int, _project: ProjectManifest = Depends(_read)
):
    return JSONResponse(read_json(_artifact_or_404(slug, file_key, version, "snapshot.json")))


@router.get("/{slug}/files/{file_key}/versions/{version}/deck")
async def get_deck_html(
    slug: str,
    file_key: str,
    version: int,
    interactive: bool = False,
    _project: ProjectManifest = Depends(_read),
):
    """The AI-designed deck as self-contained HTML — embed this in an <iframe>.

    Prefers the chat/direct-edited copy when one exists (same rule every other
    "current deck" consumer already follows — see `preview_service.deck_html_path`).
    `interactive=1` injects the click-to-select design-mode script/style just
    before `</body>` at serve time only; the artifact Playwright screenshots
    into the pptx is never touched.
    """
    repository.get_file(slug, file_key)  # 404 if the file doesn't exist
    path = preview_service.deck_html_path(slug, file_key, version)
    if not path.exists():
        raise NotFoundError("Artifact", f"{file_key}/v{version}/deck.html")
    if not interactive:
        return FileResponse(path, media_type="text/html")
    html = direct_edit_service.make_interactive_html(path.read_text(encoding="utf-8"))
    return HTMLResponse(html)


@router.get("/{slug}/files/{file_key}/versions/{version}/deck.pptx")
async def download_deck_pptx(
    slug: str, file_key: str, version: int, _project: ProjectManifest = Depends(_read)
):
    repository.get_file(slug, file_key)  # 404 if the file doesn't exist
    edited = paths.edited_dir(slug, file_key, version) / "deck.pptx"
    path = edited if edited.exists() else paths.artifact_path(slug, file_key, version, "deck.pptx")
    if not path.exists():
        raise NotFoundError("Artifact", f"{file_key}/v{version}/deck.pptx")
    filename = f"{file_key}-v{version}.pptx"
    return FileResponse(path, media_type=PPTX_MIME, filename=filename)


# ── Displayable / downloadable files (xlsx source · pptx slides · pdf report) ──

@router.get("/{slug}/files/{file_key}/versions/{version}/source")
async def get_source_file(
    slug: str,
    file_key: str,
    version: int,
    download: bool = False,
    _project: ProjectManifest = Depends(_read),
):
    """The uploaded spreadsheet — view inline or download (never modified)."""
    _, entry = _version_or_404(slug, file_key, version)
    path = paths.source_path(slug, file_key, version, entry.original_filename)
    if not path.exists():
        raise NotFoundError("Source file", f"{file_key}/v{version}")
    media = MIME_TYPES.get(entry.file_type, "application/octet-stream")
    return FileResponse(
        path,
        media_type=media,
        filename=entry.original_filename,
        content_disposition_type="attachment" if download else "inline",
    )


@router.get("/{slug}/files/{file_key}/versions/{version}/sheet")
async def get_sheet_grid(
    slug: str, file_key: str, version: int, _project: ProjectManifest = Depends(_read)
):
    """Bounded multi-sheet grid (columns + rows) for the read-only spreadsheet viewer."""
    return JSONResponse(preview_service.sheet_grid(slug, file_key, version))


@router.get("/{slug}/files/{file_key}/versions/{version}/slides")
async def list_slides(
    slug: str, file_key: str, version: int, _project: ProjectManifest = Depends(_read)
):
    """Ensure the deck's per-slide PNGs exist and return how many there are."""
    _version_or_404(slug, file_key, version)
    slides = await preview_service.ensure_slides(slug, file_key, version)
    return JSONResponse({"count": len(slides)})


@router.get("/{slug}/files/{file_key}/versions/{version}/slides/{index}")
async def get_slide(
    slug: str, file_key: str, version: int, index: int,
    _project: ProjectManifest = Depends(_read),
):
    """One rendered slide image (1-based)."""
    _version_or_404(slug, file_key, version)
    slides = await preview_service.ensure_slides(slug, file_key, version)
    if index < 1 or index > len(slides):
        raise NotFoundError("Slide", f"{file_key}/v{version}/{index}")
    return FileResponse(slides[index - 1], media_type="image/png")


@router.get("/{slug}/files/{file_key}/versions/{version}/report.pdf")
async def get_report_pdf(
    slug: str,
    file_key: str,
    version: int,
    download: bool = False,
    _project: ProjectManifest = Depends(_read),
):
    """The analysis + version-diff report as a PDF — view inline or download.

    Serves the chat-edited copy when present, else the original (built on demand).
    """
    _version_or_404(slug, file_key, version)
    edited = paths.edited_dir(slug, file_key, version) / "report.pdf"
    if edited.exists():
        path = edited
    else:
        try:
            path = await report_service.ensure_report(slug, file_key, version)
        except FileNotFoundError:
            raise NotFoundError("Report", f"{file_key}/v{version}")
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=f"{file_key}-v{version}-report.pdf",
        content_disposition_type="attachment" if download else "inline",
    )


@router.get("/{slug}/files/{file_key}/versions/{version}/graph")
async def get_version_graph(
    slug: str, file_key: str, version: int, _project: ProjectManifest = Depends(_read)
):
    """This version's sheet/insight/chart/edit tree — powers the per-version graph tab."""
    return graph_service.build_version_graph(slug, file_key, version)


@router.get("/{slug}/files/{file_key}/versions/{version}/edits")
async def get_edit_counts(
    slug: str, file_key: str, version: int, _project: ProjectManifest = Depends(_read)
):
    """How many chat edits are currently applied per artifact, e.g. {deck, report}."""
    _version_or_404(slug, file_key, version)
    return edit_history_service.edit_counts(slug, file_key, version)


@router.post("/{slug}/files/{file_key}/versions/{version}/deck/style")
async def apply_direct_style_edit(
    slug: str,
    file_key: str,
    version: int,
    payload: DirectStyleEditRequest,
    _project: ProjectManifest = Depends(_write),
    current_user: User = Depends(get_current_user),
):
    """Restyle one clicked slide element directly (no chat prompt) — same undo
    stack as a chat edit (`edit_history_service`), just a code-only source for
    the new markup instead of an LLM rewrite."""
    _version_or_404(slug, file_key, version)
    return await direct_edit_service.apply_direct_style_edit(
        slug,
        file_key,
        version,
        payload.slide_index,
        [seg.model_dump() for seg in payload.element_path],
        payload.style,
        user_id=str(current_user.id),
        username=current_user.username,
    )


@router.post("/{slug}/files/{file_key}/versions/{version}/undo")
async def undo_edit(
    slug: str,
    file_key: str,
    version: int,
    artifact: str = "deck",
    _project: ProjectManifest = Depends(_write),
):
    """Discard the latest chat edit for an artifact (deck | report). Returns the new count."""
    _version_or_404(slug, file_key, version)
    if not edit_history_service.is_artifact(artifact):
        raise NotFoundError("Artifact kind", artifact)
    count = edit_history_service.undo_last(slug, file_key, version, artifact)
    return {"artifact": artifact, "count": count}


@router.post("/{slug}/files/{file_key}/versions/{version}/reset")
async def reset_edits(
    slug: str,
    file_key: str,
    version: int,
    artifact: str = "deck",
    _project: ProjectManifest = Depends(_write),
):
    """Discard all chat edits for an artifact (deck | report), reverting to the original."""
    _version_or_404(slug, file_key, version)
    if not edit_history_service.is_artifact(artifact):
        raise NotFoundError("Artifact kind", artifact)
    count = edit_history_service.discard_all(slug, file_key, version, artifact)
    return {"reset": True, "artifact": artifact, "count": count}
