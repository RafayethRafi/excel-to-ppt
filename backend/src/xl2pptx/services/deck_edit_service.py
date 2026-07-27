"""Apply a chat instruction to the deck: rewrite the slide markup, re-render.

The uploaded spreadsheet is never touched. The LLM only edits the AI slide body
(style + `<section class="slide">`s); code re-injects the chart data island and
all numbers when re-assembling, so a figure or chart value can never be changed
by prose. Output is written to the version's `edited/` working copy (the original
pipeline output stays immutable), and the viewer prefers it.
"""

from __future__ import annotations

import re

from xl2pptx.core.loader import load_prompt
from xl2pptx.core.logging_config import get_logger
from xl2pptx.llm.workflows.deck_workflow.nodes.parse import parse_workbook
from xl2pptx.services import (
    dataprep_service,
    deck_assembly_service,
    edit_history_service,
    gemini_service,
    html_render_service,
    pptx_export_service,
    preview_service,
)
from xl2pptx.storage import paths
from xl2pptx.storage.manifests import read_file_manifest, read_json

logger = get_logger(__name__)

_FENCE_RE = re.compile(r"^\s*```(?:html)?\s*|\s*```\s*$", re.IGNORECASE)


def _strip_fences(text: str) -> str:
    return _FENCE_RE.sub("", text).strip()


def _extract_body(document: str) -> str:
    """Inner <body>…</body> of an assembled deck (fallback when deck_body.html is
    absent, e.g. decks generated before edit support)."""
    low = document.lower()
    i, j = low.find("<body>"), low.rfind("</body>")
    if i != -1 and j != -1:
        return document[i + len("<body>") : j].strip()
    return document


def _load_editable_body(project_slug: str, file_key: str, version: int) -> str:
    """The current slide markup: edited copy → original deck_body.html → extract
    from the assembled deck.html."""
    ed = paths.edited_dir(project_slug, file_key, version)
    for candidate in (ed / "deck_body.html", paths.artifact_path(project_slug, file_key, version, "deck_body.html")):
        if candidate.exists():
            return candidate.read_text(encoding="utf-8")
    deck = ed / "deck.html"
    if not deck.exists():
        deck = paths.artifact_path(project_slug, file_key, version, "deck.html")
    if deck.exists():
        return _extract_body(deck.read_text(encoding="utf-8"))
    raise FileNotFoundError(f"No deck to edit for {file_key}/v{version}")


def _load_chart_data(project_slug: str, file_key: str, version: int) -> dict:
    """chart_data.json if present, else recomputed from the source (owned by code)."""
    path = paths.artifact_path(project_slug, file_key, version, "chart_data.json")
    if path.exists():
        return read_json(path)
    manifest = read_file_manifest(paths.file_manifest_path(project_slug, file_key))
    entry = manifest.version(version) if manifest else None
    if entry is None:
        return {}
    src = paths.source_path(project_slug, file_key, version, entry.original_filename)
    workbook = parse_workbook(entry.file_type, src.read_bytes())
    return dataprep_service.build_chart_datasets(workbook)


async def _rewrite_body(body: str, instruction: str) -> str:
    system = load_prompt("deck_edit", "system_prompt")
    user = load_prompt("deck_edit", "user_prompt").format(instruction=instruction, body=body)
    out = await gemini_service.generate_text(system, user, temperature=0.7)
    return _strip_fences(out)


async def apply_deck_edit(
    project_slug: str,
    file_key: str,
    version: int,
    instruction: str,
    *,
    user_id: str | None = None,
    username: str | None = None,
) -> dict:
    """Rewrite the deck per `instruction`, re-render, and write the edited copy.

    Returns an edit record {artifact, file_key, version}. Raises on an invalid
    rewrite (no slides) — the caller keeps the previous copy and reports it.
    """
    body = _load_editable_body(project_slug, file_key, version)
    chart_data = _load_chart_data(project_slug, file_key, version)

    new_body = await _rewrite_body(body, instruction)
    if "slide" not in new_body.lower() or len(new_body) < 40:
        raise ValueError("The edited deck came back empty or without any slides.")

    manifest = read_file_manifest(paths.file_manifest_path(project_slug, file_key))
    display_name = manifest.display_name if manifest else file_key
    full_html = deck_assembly_service.build_deck_html(
        new_body, chart_data, title=f"{display_name} v{version}"
    )

    pngs = await html_render_service.render_slides_to_png(full_html)

    ed = paths.edited_dir(project_slug, file_key, version)
    ed.mkdir(parents=True, exist_ok=True)
    (ed / "deck_body.html").write_text(new_body, encoding="utf-8")
    (ed / "deck.html").write_text(full_html, encoding="utf-8")
    pptx_export_service.pngs_to_pptx(pngs, ed / "deck.pptx")
    preview_service.save_slides(project_slug, file_key, version, pngs, to_edited=True)
    edit_history_service.snapshot_after_edit(
        project_slug, file_key, version, "deck", user_id=user_id, username=username
    )

    logger.info("Applied deck edit to %s/v%d (%d slides)", file_key, version, len(pngs))
    return {"artifact": "deck", "file_key": file_key, "version": version}
