"""Design node — Gemini writes the themed deck body: a `<style>` block +
`<section class="slide">`s, with charts as `<div class="chart">` placeholders."""

import json
from datetime import date

from xl2pptx.core.config import settings
from xl2pptx.core.loader import load_prompt
from xl2pptx.llm.workflows.deck_workflow.state import PipelineState
from xl2pptx.services import dataprep_service, gemini_service


def _strip_fences(html: str) -> str:
    """Remove a ```html … ``` wrapper if the model added one."""
    s = html.strip()
    if s.startswith("```"):
        s = s.split("\n", 1)[1] if "\n" in s else s
        if s.rstrip().endswith("```"):
            s = s.rstrip()[:-3]
    return s.strip()


async def design_deck(
    *,
    title: str,
    file_name: str,
    version: int,
    prev_version: int | None,
    date: str,
    insights: dict,
    chart_catalog: list,
    change: dict | None,
) -> str:
    """Return the AI-designed deck body: a `<style>` block + `<section class="slide">`s."""
    system = load_prompt("deck/design", "system_prompt").format(
        slide_w=settings.SLIDE_WIDTH,
        slide_h=settings.SLIDE_HEIGHT,
        version=version,
        prev_version=prev_version if prev_version else 0,
        max_slides=settings.MAX_SLIDES_PER_DECK,
    )
    if change:
        change_context = (
            f"CHANGE SECTION — include a 'What changed since v{prev_version}' slide.\n"
            f"Change stats: {json.dumps(change.get('stats', {}), default=str)}\n"
            f"Change narrative: {change.get('narrative', '')}"
        )
    else:
        change_context = "This is version 1 — no change section."

    user = load_prompt("deck/design", "user_prompt").format(
        title=title,
        file_name=file_name,
        version=version,
        date=date,
        change_context=change_context,
        insights_json=json.dumps(insights, default=str)[:30000],
        chart_catalog_json=json.dumps(chart_catalog, default=str)[:8000],
    )
    html = await gemini_service.generate_text(system, user, temperature=0.8)
    return _strip_fences(html)


async def design_node(state: PipelineState) -> None:
    catalog = dataprep_service.chart_catalog(state.chart_data)
    state.deck_html = await design_deck(
        title=f"{state.display_name} — v{state.version}",
        file_name=state.file_name,
        version=state.version,
        prev_version=state.prev_version,
        date=date.today().isoformat(),
        insights=state.insights or {},
        chart_catalog=catalog,
        change=state.change,
    )
