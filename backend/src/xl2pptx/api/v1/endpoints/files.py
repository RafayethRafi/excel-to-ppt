"""File + version endpoints.

Upload a spreadsheet → it's saved as the next version of its file (matched by
filename slug) → the analyze→deck pipeline runs in the background. Poll the file
manifest for per-version status; fetch analysis/changes JSON and the deck.
"""

from fastapi import APIRouter, BackgroundTasks, File, UploadFile
from fastapi.responses import FileResponse, JSONResponse

from xl2pptx.api.v1.schemas.project import UploadResponse
from xl2pptx.core.constants.file_types import PPTX_MIME
from xl2pptx.core.exceptions import NotFoundError
from xl2pptx.storage import paths, repository
from xl2pptx.storage.manifests import FileManifest, read_json
from xl2pptx.llm.workflows.deck_workflow import graph

router = APIRouter()


@router.post("/{slug}/files", response_model=UploadResponse, status_code=201)
async def upload_file(slug: str, background: BackgroundTasks, file: UploadFile = File(...)):
    """Ingest an upload as v1 (new file) or v(N+1) (same name) and kick off the pipeline."""
    data = await file.read()
    result = await repository.ingest_upload(slug, file.filename or "upload", data)
    if result.is_new_version:
        background.add_task(
            graph.run_pipeline, slug, result.file.file_key, result.version.version
        )
    return UploadResponse(
        file=result.file, version=result.version, is_new_version=result.is_new_version
    )


@router.get("/{slug}/files", response_model=list[FileManifest])
async def list_files(slug: str):
    return repository.list_files(slug)


@router.get("/{slug}/files/{file_key}", response_model=FileManifest)
async def get_file(slug: str, file_key: str):
    return repository.get_file(slug, file_key)


def _artifact_or_404(slug: str, file_key: str, version: int, name: str):
    repository.get_file(slug, file_key)  # 404 if the file doesn't exist
    path = paths.artifact_path(slug, file_key, version, name)
    if not path.exists():
        raise NotFoundError("Artifact", f"{file_key}/v{version}/{name}")
    return path


@router.get("/{slug}/files/{file_key}/versions/{version}/analysis")
async def get_analysis(slug: str, file_key: str, version: int):
    return JSONResponse(read_json(_artifact_or_404(slug, file_key, version, "analysis.json")))


@router.get("/{slug}/files/{file_key}/versions/{version}/changes")
async def get_changes(slug: str, file_key: str, version: int):
    return JSONResponse(read_json(_artifact_or_404(slug, file_key, version, "changes.json")))


@router.get("/{slug}/files/{file_key}/versions/{version}/snapshot")
async def get_snapshot(slug: str, file_key: str, version: int):
    return JSONResponse(read_json(_artifact_or_404(slug, file_key, version, "snapshot.json")))


@router.get("/{slug}/files/{file_key}/versions/{version}/deck")
async def get_deck_html(slug: str, file_key: str, version: int):
    """The AI-designed deck as self-contained HTML — embed this in an <iframe>."""
    path = _artifact_or_404(slug, file_key, version, "deck.html")
    return FileResponse(path, media_type="text/html")


@router.get("/{slug}/files/{file_key}/versions/{version}/deck.pptx")
async def download_deck_pptx(slug: str, file_key: str, version: int):
    path = _artifact_or_404(slug, file_key, version, "deck.pptx")
    filename = f"{file_key}-v{version}.pptx"
    return FileResponse(path, media_type=PPTX_MIME, filename=filename)
