"""Build the per-version analysis report (insights + version diff) as a PDF.

The report is an app-created, downloadable/viewable document distinct from the
slide deck: it renders the code-computed insights (``analysis.json``) and, for
v≥2, the authoritative diff + narrative (``changes.json``) as an ordinary A4
document via headless Chromium (``html_render_service.render_html_to_pdf``).

``build_report_html`` is pure (dicts → HTML string); ``ensure_report`` reads the
already-written JSON artifacts, (re)builds ``report.html`` + ``report.pdf`` when
missing, and returns the PDF path. Numbers come straight from the JSON — the
report never invents a figure (same "code owns the numbers" rule as the deck).
"""

from __future__ import annotations

import html
from pathlib import Path

from xl2pptx.core.logging_config import get_logger
from xl2pptx.services import html_render_service
from xl2pptx.storage import paths
from xl2pptx.storage.manifests import read_json

logger = get_logger(__name__)

# Human labels for the diff stat keys (in display order).
_STAT_LABELS = [
    ("rows_added", "Rows added"),
    ("rows_removed", "Rows removed"),
    ("rows_modified", "Rows modified"),
    ("cells_changed", "Cells changed"),
    ("columns_added", "Columns added"),
    ("columns_removed", "Columns removed"),
]


def _esc(value) -> str:
    return html.escape("" if value is None else str(value))


def _report_style() -> str:
    return (
        "@page{size:A4;margin:18mm 16mm;}"
        "*{box-sizing:border-box;}"
        "body{margin:0;color:#1f2937;font-family:system-ui,-apple-system,"
        "'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.55;}"
        "h1{font-size:22px;margin:0 0 2px;color:#111827;}"
        "h2{font-size:15px;margin:26px 0 8px;padding-bottom:4px;"
        "border-bottom:2px solid #e5e7eb;color:#111827;}"
        "h3{font-size:13px;margin:16px 0 4px;color:#1f2937;}"
        ".meta{color:#6b7280;font-size:11px;margin-bottom:18px;}"
        ".summary{background:#f9fafb;border:1px solid #eef2f7;border-radius:8px;"
        "padding:12px 14px;margin:8px 0 4px;}"
        ".sheet{margin:14px 0;padding:12px 14px;border:1px solid #eef2f7;border-radius:8px;}"
        ".sheet-summary{color:#4b5563;margin:2px 0 8px;}"
        ".insight{margin:8px 0;padding-left:12px;border-left:3px solid #6366f1;}"
        ".insight .t{font-weight:600;}"
        ".insight .d{color:#4b5563;}"
        "table{border-collapse:collapse;width:100%;margin:8px 0;font-size:11px;}"
        "th,td{border:1px solid #e5e7eb;padding:5px 8px;text-align:left;}"
        "th{background:#f3f4f6;font-weight:600;}"
        ".narrative{margin:8px 0;}"
        ".chip{display:inline-block;background:#eef2ff;color:#4338ca;border-radius:999px;"
        "padding:1px 10px;font-size:11px;font-weight:600;}"
    )


def _insights_section(analysis: dict) -> str:
    parts: list[str] = []
    overall = (analysis or {}).get("overall_summary")
    if overall:
        parts.append(f'<div class="summary">{_esc(overall)}</div>')
    for sheet in (analysis or {}).get("sheets", []) or []:
        rows = [f'<div class="sheet"><h3>{_esc(sheet.get("sheet"))}</h3>']
        if sheet.get("summary"):
            rows.append(f'<div class="sheet-summary">{_esc(sheet["summary"])}</div>')
        for ins in sheet.get("insights", []) or []:
            rows.append(
                '<div class="insight">'
                f'<div class="t">{_esc(ins.get("title"))}</div>'
                f'<div class="d">{_esc(ins.get("detail"))}</div>'
                "</div>"
            )
        rows.append("</div>")
        parts.append("".join(rows))
    return "".join(parts) or '<div class="summary">No analysis available.</div>'


def _changes_section(changes: dict) -> str:
    if not changes:
        return ""
    stats = changes.get("stats", {}) or {}
    rows = []
    for key, label in _STAT_LABELS:
        val = stats.get(key)
        if isinstance(val, list):
            val = ", ".join(map(str, val)) if val else "—"
        rows.append(f"<tr><th>{_esc(label)}</th><td>{_esc(val if val not in (None, '') else '—')}</td></tr>")
    from_v = changes.get("from_version")
    to_v = changes.get("to_version")
    narrative = changes.get("narrative")
    return (
        f'<h2>Changes since previous version</h2>'
        f'<p><span class="chip">v{_esc(from_v)} → v{_esc(to_v)}</span></p>'
        + (f'<div class="narrative">{_esc(narrative)}</div>' if narrative else "")
        + f"<table><tbody>{''.join(rows)}</tbody></table>"
    )


def build_report_html(
    analysis: dict, changes: dict | None, *, display_name: str, version: int
) -> str:
    """Render the analysis + (optional) diff into a self-contained A4 HTML document."""
    title = f"{display_name} — Analysis Report (v{version})"
    body = (
        f"<h1>{_esc(display_name)}</h1>"
        f'<div class="meta">Analysis Report · Version {version}</div>'
        f"<h2>Analysis</h2>{_insights_section(analysis)}"
        f"{_changes_section(changes)}"
    )
    return (
        "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\">"
        f"<title>{_esc(title)}</title><style>{_report_style()}</style>"
        f"</head><body>{body}</body></html>"
    )


async def ensure_report(project_slug: str, file_key: str, version: int) -> Path:
    """Build report.html + report.pdf from the version's JSON artifacts if missing.

    Returns the report.pdf path. Requires analysis.json to exist (it is written by
    the analyze node before render). changes.json is optional (v1 has none).
    """
    pdf_path = paths.artifact_path(project_slug, file_key, version, "report.pdf")
    html_path = paths.artifact_path(project_slug, file_key, version, "report.html")
    if pdf_path.exists():
        return pdf_path

    analysis_path = paths.artifact_path(project_slug, file_key, version, "analysis.json")
    if not analysis_path.exists():
        raise FileNotFoundError(f"analysis.json missing for {file_key}/v{version}")
    analysis = read_json(analysis_path)

    changes_path = paths.artifact_path(project_slug, file_key, version, "changes.json")
    changes = read_json(changes_path) if changes_path.exists() else None

    # display_name comes off the file manifest.
    manifest = read_json(paths.file_manifest_path(project_slug, file_key))
    display_name = manifest.get("display_name", file_key)

    report_html = build_report_html(
        analysis, changes, display_name=display_name, version=version
    )
    html_path.parent.mkdir(parents=True, exist_ok=True)
    html_path.write_text(report_html, encoding="utf-8")

    pdf_bytes = await html_render_service.render_html_to_pdf(report_html)
    pdf_path.write_bytes(pdf_bytes)
    logger.info("Built report for %s/v%d", file_key, version)
    return pdf_path
