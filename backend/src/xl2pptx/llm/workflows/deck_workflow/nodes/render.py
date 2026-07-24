"""Render node — assemble the full offline HTML deck, screenshot each slide
with Playwright, pack the PNGs into deck.pptx, persist the PNGs for the viewer,
and build the analysis report PDF. No LLM here."""

from xl2pptx.core.logging_config import get_logger
from xl2pptx.llm.workflows.deck_workflow.state import PipelineState
from xl2pptx.services import (
    deck_assembly_service,
    html_render_service,
    pptx_export_service,
    preview_service,
    report_service,
)
from xl2pptx.storage import paths, repository

logger = get_logger(__name__)


async def render_node(state: PipelineState) -> None:
    full_html = deck_assembly_service.build_deck_html(
        state.deck_html or "", state.chart_data, title=f"{state.display_name} v{state.version}"
    )
    html_path = paths.artifact_path(state.project_slug, state.file_key, state.version, "deck.html")
    html_path.write_text(full_html, encoding="utf-8")
    # Persist the AI's slide markup on its own so chat edits work on it directly
    # (not the ~240KB assembled doc with inlined Chart.js).
    paths.artifact_path(state.project_slug, state.file_key, state.version, "deck_body.html").write_text(
        state.deck_html or "", encoding="utf-8"
    )

    pngs = await html_render_service.render_slides_to_png(full_html)
    pptx_path = paths.artifact_path(state.project_slug, state.file_key, state.version, "deck.pptx")
    pptx_export_service.pngs_to_pptx(pngs, pptx_path)
    # Reuse the same PNGs for the stable in-app slide carousel (no re-render).
    preview_service.save_slides(state.project_slug, state.file_key, state.version, pngs)
    repository.mark_artifact(state.project_slug, state.file_key, state.version, artifact="deck")
    repository.mark_artifact(state.project_slug, state.file_key, state.version, artifact="slides")

    # Build the analysis + diff report PDF (reads the JSON artifacts written by the
    # analyze/changes nodes). Never fatal to the deck — a report failure is logged.
    try:
        await report_service.ensure_report(state.project_slug, state.file_key, state.version)
        repository.mark_artifact(state.project_slug, state.file_key, state.version, artifact="report")
    except Exception:  # noqa: BLE001
        logger.exception(
            "%s/v%d: report build failed (deck still ok)", state.file_key, state.version
        )
