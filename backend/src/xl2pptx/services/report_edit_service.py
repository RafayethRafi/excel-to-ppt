"""Apply a chat instruction to the PDF report: rewrite report.html, re-render PDF.

Same guardrails as the deck editor — the LLM may reword/restructure/restyle but
never changes a number (all figures are code-computed). Output goes to the
version's `edited/` working copy; the original report stays immutable.
"""

from __future__ import annotations

import re

from xl2pptx.core.loader import load_prompt
from xl2pptx.core.logging_config import get_logger
from xl2pptx.services import (
    edit_history_service,
    gemini_service,
    html_render_service,
    report_service,
)
from xl2pptx.storage import paths

logger = get_logger(__name__)

_FENCE_RE = re.compile(r"^\s*```(?:html)?\s*|\s*```\s*$", re.IGNORECASE)


def _strip_fences(text: str) -> str:
    return _FENCE_RE.sub("", text).strip()


async def _load_report_html(project_slug: str, file_key: str, version: int) -> str:
    """Current report HTML: edited copy → original (built on demand if needed)."""
    edited = paths.edited_dir(project_slug, file_key, version) / "report.html"
    if edited.exists():
        return edited.read_text(encoding="utf-8")
    original = paths.artifact_path(project_slug, file_key, version, "report.html")
    if not original.exists():
        await report_service.ensure_report(project_slug, file_key, version)
    return original.read_text(encoding="utf-8")


async def apply_report_edit(
    project_slug: str,
    file_key: str,
    version: int,
    instruction: str,
    *,
    user_id: str | None = None,
    username: str | None = None,
) -> dict:
    """Rewrite the report per `instruction`, re-render the PDF, write the edited copy."""
    report_html = await _load_report_html(project_slug, file_key, version)

    system = load_prompt("report_edit", "system_prompt")
    user = load_prompt("report_edit", "user_prompt").format(
        instruction=instruction, report=report_html
    )
    new_html = _strip_fences(await gemini_service.generate_text(system, user, temperature=0.5))
    if "<" not in new_html or len(new_html) < 60:
        raise ValueError("The edited report came back empty or malformed.")

    pdf_bytes = await html_render_service.render_html_to_pdf(new_html)

    ed = paths.edited_dir(project_slug, file_key, version)
    ed.mkdir(parents=True, exist_ok=True)
    (ed / "report.html").write_text(new_html, encoding="utf-8")
    (ed / "report.pdf").write_bytes(pdf_bytes)
    edit_history_service.snapshot_after_edit(
        project_slug, file_key, version, "report", user_id=user_id, username=username
    )

    logger.info("Applied report edit to %s/v%d", file_key, version)
    return {"artifact": "report", "file_key": file_key, "version": version}
