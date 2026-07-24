"""Stable in-app previews for the three displayable file types.

- ``ensure_slides`` renders the deck's HTML into per-slide PNGs (cached under
  ``slides/``) — the stable pptx viewer shows these crisp images instead of a
  squeezed live-HTML iframe. Prefers the chat-edited ``edited/deck.html`` when
  present, else the original ``deck.html``.
- ``sheet_grid`` parses the uploaded spreadsheet into a bounded JSON grid for the
  read-only spreadsheet viewer (the upload is never modified).
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from xl2pptx.core.config import settings
from xl2pptx.core.exceptions import NotFoundError
from xl2pptx.core.logging_config import get_logger
from xl2pptx.llm.workflows.deck_workflow.nodes.parse import parse_workbook
from xl2pptx.services import html_render_service
from xl2pptx.storage import paths
from xl2pptx.storage.manifests import read_file_manifest

logger = get_logger(__name__)

# Display caps for the spreadsheet grid (the viewer is a preview, not the file).
MAX_GRID_ROWS = 500
MAX_GRID_COLS = 60


def edited_deck_exists(project_slug: str, file_key: str, version: int) -> bool:
    return (paths.edited_dir(project_slug, file_key, version) / "deck.html").exists()


def _deck_html_path(project_slug: str, file_key: str, version: int) -> Path:
    """The current deck source: the chat-edited copy if it exists, else the original."""
    if edited_deck_exists(project_slug, file_key, version):
        return paths.edited_dir(project_slug, file_key, version) / "deck.html"
    return paths.artifact_path(project_slug, file_key, version, "deck.html")


def current_slides_dir(project_slug: str, file_key: str, version: int) -> Path:
    """Where the *current* deck's slides live: edited/slides when an edit exists,
    else the original slides/."""
    if edited_deck_exists(project_slug, file_key, version):
        return paths.edited_dir(project_slug, file_key, version) / "slides"
    return paths.slides_dir(project_slug, file_key, version)


def existing_slides(project_slug: str, file_key: str, version: int) -> list[Path]:
    """Sorted slide PNGs for the current deck (empty list if none rendered yet)."""
    sdir = current_slides_dir(project_slug, file_key, version)
    if not sdir.exists():
        return []
    return sorted(sdir.glob("slide-*.png"))


def save_slides(
    project_slug: str, file_key: str, version: int, pngs: list[bytes], *, to_edited: bool = False
) -> list[Path]:
    """Persist rendered slide PNGs (overwriting any prior set in that location)."""
    if to_edited:
        sdir = paths.edited_dir(project_slug, file_key, version) / "slides"
    else:
        sdir = paths.slides_dir(project_slug, file_key, version)
    sdir.mkdir(parents=True, exist_ok=True)
    for old in sdir.glob("slide-*.png"):
        old.unlink()
    written = []
    for i, png in enumerate(pngs, start=1):
        p = sdir / f"slide-{i:02d}.png"
        p.write_bytes(png)
        written.append(p)
    return written


async def ensure_slides(project_slug: str, file_key: str, version: int) -> list[Path]:
    """Return the current deck's slide PNGs, rendering + caching them if absent."""
    existing = existing_slides(project_slug, file_key, version)
    if existing:
        return existing

    html_path = _deck_html_path(project_slug, file_key, version)
    if not html_path.exists():
        raise NotFoundError("Deck", f"{file_key}/v{version}")

    pngs = await html_render_service.render_slides_to_png(html_path.read_text(encoding="utf-8"))
    return save_slides(
        project_slug, file_key, version, pngs,
        to_edited=edited_deck_exists(project_slug, file_key, version),
    )


def _json_safe_rows(df: pd.DataFrame, max_rows: int, max_cols: int) -> dict:
    """A bounded, JSON-serializable grid: column names + string-ish cell values."""
    total_rows, total_cols = df.shape
    view = df.iloc[:max_rows, :max_cols]
    # NaN/NaT → None so JSON is clean; everything else stringified for display safety.
    cleaned = view.where(pd.notna(view), None)
    rows = [
        ["" if v is None else str(v) for v in record]
        for record in cleaned.itertuples(index=False, name=None)
    ]
    return {
        "columns": [str(c) for c in view.columns],
        "rows": rows,
        "row_count": int(total_rows),
        "column_count": int(total_cols),
        "truncated": bool(total_rows > max_rows or total_cols > max_cols),
    }


def sheet_grid(
    project_slug: str,
    file_key: str,
    version: int,
    *,
    max_rows: int = MAX_GRID_ROWS,
    max_cols: int = MAX_GRID_COLS,
) -> dict:
    """Parse the uploaded spreadsheet into a bounded multi-sheet grid for display."""
    manifest = read_file_manifest(paths.file_manifest_path(project_slug, file_key))
    entry = manifest.version(version) if manifest else None
    if entry is None:
        raise NotFoundError("Version", f"{file_key}/v{version}")

    src = paths.source_path(project_slug, file_key, version, entry.original_filename)
    if not src.exists():
        raise NotFoundError("Source file", f"{file_key}/v{version}")

    workbook = parse_workbook(entry.file_type, src.read_bytes())
    sheets = [
        {"name": s.name, **_json_safe_rows(s.df, max_rows, max_cols)}
        for s in workbook.sheets
    ]
    return {"file_type": entry.file_type, "sheet_count": len(sheets), "sheets": sheets}
