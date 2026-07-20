"""Deck workflow graph: ingest → parse → (analyze ‖ changes) → design → render.

Runs as a FastAPI BackgroundTask after a version is ingested. Status + progress
are recorded on the version entry in file.json (the frontend polls it).
"""

import asyncio

from xl2pptx.core.config import settings
from xl2pptx.core.logging_config import get_logger
from xl2pptx.llm.workflows.deck_workflow.nodes.changes import changes_node
from xl2pptx.llm.workflows.deck_workflow.nodes.design import design_node
from xl2pptx.llm.workflows.deck_workflow.nodes.insights import analyze_node
from xl2pptx.llm.workflows.deck_workflow.nodes.parse import parse_node
from xl2pptx.llm.workflows.deck_workflow.nodes.render import render_node
from xl2pptx.llm.workflows.deck_workflow.state import PipelineState
from xl2pptx.storage import paths, repository
from xl2pptx.storage.manifests import read_file_manifest

logger = get_logger(__name__)


async def run_pipeline(project_slug: str, file_key: str, version: int) -> None:
    """Execute the full analyze→deck pipeline for one file version."""
    manifest = read_file_manifest(paths.file_manifest_path(project_slug, file_key))
    entry = manifest.version(version) if manifest else None
    if entry is None:
        logger.error(f"run_pipeline: {project_slug}/{file_key}/v{version} not found")
        return

    state = PipelineState(
        project_slug=project_slug,
        file_key=file_key,
        version=version,
        file_name=entry.original_filename,
        display_name=manifest.display_name,
        file_type=entry.file_type,
    )

    repository.set_version_status(project_slug, file_key, version, status="processing")
    try:
        if not settings.ENABLE_AI:
            raise RuntimeError("AI is disabled (ENABLE_AI=false); cannot analyze/design deck.")

        await parse_node(state)
        # Parallel wave: sheet insights and (v>=2) change analysis are independent.
        await asyncio.gather(analyze_node(state), changes_node(state))
        await design_node(state)
        await render_node(state)

        repository.set_version_status(project_slug, file_key, version, status="completed")
        logger.info(f"{project_slug}/{file_key}/v{version}: pipeline completed")
    except Exception as e:  # noqa: BLE001
        logger.exception(f"{project_slug}/{file_key}/v{version}: pipeline failed")
        try:
            repository.set_version_status(
                project_slug, file_key, version, status="failed", error=str(e)[:2000]
            )
        except Exception:  # noqa: BLE001 — storage itself gone (e.g. folder deleted mid-run)
            logger.exception(f"{project_slug}/{file_key}/v{version}: could not record failure")
