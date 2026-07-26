"""Insights node — Gemini reads the snapshot + sheet previews and returns
structured per-sheet insights (analysis.json)."""

import json

from xl2pptx.core.loader import load_prompt
from xl2pptx.llm.workflows.deck_workflow.schemas.insights import DeckInsights
from xl2pptx.llm.workflows.deck_workflow.state import PipelineState
from xl2pptx.services import dataprep_service, gemini_service
from xl2pptx.storage import paths, repository
from xl2pptx.storage.manifests import write_data


async def analyze_sheets(
    *, file_name: str, snapshot: dict, previews: dict[str, str], chart_catalog: list
) -> dict:
    """Return insights (DeckInsights) as a JSON-serializable dict."""
    system = load_prompt("deck/insights", "system_prompt")
    previews_text = "\n\n".join(f"### {name}\n{csv}" for name, csv in previews.items())
    user = load_prompt("deck/insights", "user_prompt").format(
        file_name=file_name,
        snapshot_json=json.dumps(snapshot, default=str)[:20000],
        previews=previews_text[:40000],
        chart_catalog_json=json.dumps(chart_catalog, default=str)[:8000],
    )
    result = await gemini_service.generate_structured(system, user, DeckInsights, temperature=0.3)
    return result.model_dump()


async def analyze_node(state: PipelineState) -> None:
    previews = {s.name: dataprep_service.sheet_preview_csv(s) for s in state.workbook.sheets}
    # state.chart_data is already built by parse_node (runs before this, per graph.py) —
    # handing its catalog to the model lets an insight cite which chart it's grounded in.
    catalog = dataprep_service.chart_catalog(state.chart_data)
    state.insights = await analyze_sheets(
        file_name=state.display_name, snapshot=state.snapshot, previews=previews, chart_catalog=catalog
    )
    write_data(
        paths.artifact_path(state.project_slug, state.file_key, state.version, "analysis.json"),
        state.insights,
    )
    repository.mark_artifact(state.project_slug, state.file_key, state.version, artifact="analysis")
