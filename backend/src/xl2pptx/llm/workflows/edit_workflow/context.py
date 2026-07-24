"""Build the project context block handed to the edit-chat agent.

Reads the filesystem (projects/files/versions are folders + JSON manifests) and
summarizes what the assistant needs: the project, its files and versions, and —
for the currently open target — its analysis summary. Bounded so the prompt
stays small.
"""

from __future__ import annotations

from typing import Optional

from xl2pptx.core.logging_config import get_logger
from xl2pptx.storage import paths, repository
from xl2pptx.storage.manifests import read_json

logger = get_logger(__name__)


def _analysis_summary(project_slug: str, file_key: str, version: int) -> str:
    path = paths.artifact_path(project_slug, file_key, version, "analysis.json")
    if not path.exists():
        return ""
    try:
        data = read_json(path)
    except Exception:  # noqa: BLE001
        return ""
    overall = (data or {}).get("overall_summary", "")
    return overall[:600]


def build_context(project_slug: str, target: Optional[dict]) -> str:
    """A compact text description of the project for the agent's system turn."""
    lines: list[str] = []
    try:
        project = repository.get_project(project_slug)
        lines.append(f'Project: "{project.name}" (slug: {project.slug})')
        if project.description:
            lines.append(f"Description: {project.description}")
    except Exception:  # noqa: BLE001
        lines.append(f"Project slug: {project_slug}")

    try:
        files = repository.list_files(project_slug)
    except Exception:  # noqa: BLE001
        files = []

    if files:
        lines.append("\nFiles:")
        for f in files:
            done = [v.version for v in f.versions if v.status == "completed"]
            lines.append(
                f"- {f.display_name} (file_key={f.file_key}, type={f.file_type}); "
                f"versions with a deck+report: {done or 'none yet'}; latest v{f.latest_version}"
            )
    else:
        lines.append("\nNo files uploaded yet.")

    if target and target.get("file_key") and target.get("version"):
        fk, ver = target["file_key"], int(target["version"])
        art = target.get("artifact") or "deck"
        lines.append(
            f'\nCurrently open: file_key={fk}, version v{ver}, viewing the "{art}".'
        )
        summary = _analysis_summary(project_slug, fk, ver)
        if summary:
            lines.append(f"Analysis summary of the open version: {summary}")

    return "\n".join(lines)
