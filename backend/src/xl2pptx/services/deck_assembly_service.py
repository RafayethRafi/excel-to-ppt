"""Assemble AI-generated slide HTML into a self-contained, offline deck document.

The AI returns a series of ``<section class="slide">…</section>`` elements (with
``<div class="chart" data-key="KEY" data-type="bar"></div>`` placeholders). This
module wraps that markup in a complete HTML document whose ``<head>``:

  * sizes every ``.slide`` to exactly ``width × height`` px and removes page margins,
  * inlines the vendored Chart.js UMD build and ``render.js`` (zero external requests),
  * injects a ``window.__DECK_DATA`` JSON island *before* ``render.js``.

If the AI already returned a full HTML document (``<!doctype`` / ``<html>``), we do
not double-wrap: we only inject the data island + Chart.js + render.js into it.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from xl2pptx.core.config import settings
from xl2pptx.core.logging_config import get_logger

logger = get_logger(__name__)

_ASSETS_DIR = Path(__file__).parent / "assets"
_CHART_JS = _ASSETS_DIR / "chart.umd.min.js"
_RENDER_JS = _ASSETS_DIR / "render.js"


@lru_cache(maxsize=None)
def _read_asset(path: str) -> str:
    """Read and cache an asset file's text; empty string if it is missing."""
    p = Path(path)
    try:
        return p.read_text(encoding="utf-8")
    except FileNotFoundError:
        logger.error("Render asset missing: %s", p)
        return ""


def _script_safe_json(data: dict) -> str:
    """Serialize ``data`` for embedding inside a <script> tag.

    ``</`` is escaped so a stray ``</script>`` inside string values cannot break
    out of the script element.
    """
    return json.dumps(data, ensure_ascii=False, default=str).replace("</", "<\\/")


def _deck_style(width: int, height: int) -> str:
    """CSS that pins each slide to an exact pixel box and strips page margins."""
    return (
        "*{box-sizing:border-box;}"
        "html,body{margin:0;padding:0;background:#fff;}"
        "body{-webkit-font-smoothing:antialiased;font-family:system-ui,"
        "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;}"
        f".slide{{width:{width}px;height:{height}px;overflow:hidden;position:relative;"
        "margin:0;background:#fff;page-break-after:always;break-after:page;}"
        ".slide .chart{position:relative;width:100%;min-height:200px;}"
        ".slide canvas{max-width:100%;}"
        f"@page{{size:{width}px {height}px;margin:0;}}"
    )


def _payload_scripts(chart_data: dict) -> str:
    """The three injected scripts: Chart.js, the data island, then render.js.

    Order matters — ``render.js`` uses the global ``Chart`` and reads
    ``window.__DECK_DATA``, so both must exist first.
    """
    chart_js = _read_asset(str(_CHART_JS))
    render_js = _read_asset(str(_RENDER_JS))
    data_json = _script_safe_json(chart_data or {})
    return (
        f"<script>{chart_js}</script>\n"
        f"<script>window.__DECK_DATA = {data_json};</script>\n"
        f"<script>{render_js}</script>\n"
    )


def _is_full_document(body_html: str) -> bool:
    head = body_html.lstrip()[:64].lower()
    return head.startswith("<!doctype") or head.startswith("<html")


def _inject_into_document(document: str, payload: str) -> str:
    """Insert ``payload`` into an existing full HTML document.

    Prefers just before ``</head>``; falls back to before ``</body>``; otherwise
    appends. Case-insensitive on the closing tags.
    """
    for tag in ("</head>", "</body>"):
        idx = document.lower().rfind(tag)
        if idx != -1:
            return document[:idx] + payload + document[idx:]
    return document + payload


def build_deck_html(
    body_html: str,
    chart_data: dict,
    *,
    title: str = "Deck",
    width: int | None = None,
    height: int | None = None,
) -> str:
    """Wrap AI slide markup into a complete, offline, self-contained deck document.

    Args:
        body_html: AI-generated markup — a series of ``<section class="slide">``
            elements, or (already) a full HTML document.
        chart_data: KEY -> chart spec (type/label/categories/series).
        title: document title (ignored when ``body_html`` is already a full doc).
        width/height: slide box in px; default to ``settings.SLIDE_WIDTH/HEIGHT``.

    Returns:
        A single ``<!doctype html>`` string that renders offline with no external
        requests (Chart.js + render.js are inlined).
    """
    w = width or settings.SLIDE_WIDTH
    h = height or settings.SLIDE_HEIGHT
    payload = _payload_scripts(chart_data)

    # The AI handed us a full document already — don't double-wrap, just inject.
    if _is_full_document(body_html):
        return _inject_into_document(body_html, payload)

    style = _deck_style(w, h)
    return (
        "<!doctype html>\n"
        '<html lang="en">\n'
        "<head>\n"
        '<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"<title>{title}</title>\n"
        f"<style>{style}</style>\n"
        f"{payload}"
        "</head>\n"
        "<body>\n"
        f"{body_html}\n"
        "</body>\n"
        "</html>\n"
    )
