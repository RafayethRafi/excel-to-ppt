"""Render node — assemble the full offline HTML deck, screenshot each slide
with Playwright, and pack the PNGs into deck.pptx. No LLM here."""

from xl2pptx.llm.workflows.deck_workflow.state import PipelineState
from xl2pptx.services import deck_assembly_service, html_render_service, pptx_export_service
from xl2pptx.storage import paths, repository


async def render_node(state: PipelineState) -> None:
    full_html = deck_assembly_service.build_deck_html(
        state.deck_html or "", state.chart_data, title=f"{state.display_name} v{state.version}"
    )
    html_path = paths.artifact_path(state.project_slug, state.file_key, state.version, "deck.html")
    html_path.write_text(full_html, encoding="utf-8")

    pngs = await html_render_service.render_slides_to_png(full_html)
    pptx_path = paths.artifact_path(state.project_slug, state.file_key, state.version, "deck.pptx")
    pptx_export_service.pngs_to_pptx(pngs, pptx_path)
    repository.mark_artifact(state.project_slug, state.file_key, state.version, artifact="deck")
