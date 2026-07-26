"""Builds a nested project → file → version → insight/chart/edit tree, plus
`cites` cross-links from an insight to the chart dataset it's grounded in.

This walks the same manifests + artifacts `llm/workflows/edit_workflow/context.py`
already reads to brief the chat agent, but keeps the full hierarchy as nodes
instead of flattening it to a text block — the tree backs the frontend's
knowledge-graph explorer (click a node, reveal its children).
"""

from __future__ import annotations

from typing import Any, Optional

from xl2pptx.services import edit_history_service
from xl2pptx.storage import paths, repository
from xl2pptx.storage.manifests import FileManifest, read_json


def _node(node_id: str, node_type: str, label: str, **meta: Any) -> dict:
    node: dict = {"id": node_id, "type": node_type, "label": label}
    cleaned = {k: v for k, v in meta.items() if v is not None}
    if cleaned:
        node["meta"] = cleaned
    return node


def _load_chart_data(project_slug: str, file_key: str, version: int) -> dict:
    path = paths.artifact_path(project_slug, file_key, version, "chart_data.json")
    if not path.exists():
        return {}
    try:
        data = read_json(path)
    except Exception:  # noqa: BLE001
        return {}
    return data if isinstance(data, dict) else {}


def _insight_nodes(
    project_slug: str, file_key: str, version: int, chart_data: dict, cites: list[dict]
) -> list[dict]:
    """One node per analyzed sheet, each with its insights as children.

    An insight whose `source_key` (set by the insights LLM call, see
    `llm/workflows/deck_workflow/nodes/insights.py`) matches a real chart-data
    key appends a `cites` edge to the shared `cites` list — grounding the
    insight's prose to the specific numbers it's citing.
    """
    path = paths.artifact_path(project_slug, file_key, version, "analysis.json")
    if not path.exists():
        return []
    try:
        data = read_json(path)
    except Exception:  # noqa: BLE001
        return []

    nodes = []
    for s_idx, sheet in enumerate(data.get("sheets", [])):
        sheet_id = f"sheet:{file_key}:{version}:{s_idx}"
        children = []
        for i_idx, insight in enumerate(sheet.get("insights", [])):
            insight_id = f"insight:{file_key}:{version}:{s_idx}:{i_idx}"
            children.append(
                _node(insight_id, "insight", insight.get("title", "Insight"), detail=insight.get("detail"))
            )
            source_key = insight.get("source_key")
            chart_entry = chart_data.get(source_key) if source_key else None
            if chart_entry:
                cites.append({
                    "from": insight_id,
                    "to": f"chart:{file_key}:{version}:{source_key}",
                    "chart_label": chart_entry.get("label") or source_key,
                })
        node = _node(
            sheet_id, "sheet", sheet.get("sheet", f"Sheet {s_idx + 1}"),
            summary=sheet.get("summary"),
        )
        if children:
            node["children"] = children
        nodes.append(node)
    return nodes


def _chart_group_node(file_key: str, version: int, chart_data: dict) -> Optional[dict]:
    """A single 'Chart data' node grouping every chart dataset for this version."""
    if not chart_data:
        return None
    children = [
        _node(f"chart:{file_key}:{version}:{key}", "chart", d.get("label") or key, chart_key=key)
        for key, d in chart_data.items()
    ]
    node = _node(f"charts:{file_key}:{version}", "chart-group", "Chart data")
    node["children"] = children
    return node


def _edit_nodes(project_slug: str, file_key: str, version: int) -> list[dict]:
    """One node per artifact (deck/report) that has at least one applied chat edit."""
    counts = edit_history_service.edit_counts(project_slug, file_key, version)
    return [
        _node(
            f"edit:{file_key}:{version}:{artifact}",
            "edit",
            f"{count} {artifact} edit{'s' if count != 1 else ''}",
            artifact=artifact,
            count=count,
        )
        for artifact, count in counts.items()
        if count > 0
    ]


def _version_node(project_slug: str, file_key: str, entry, cites: list[dict]) -> dict:
    node = _node(
        f"version:{file_key}:{entry.version}",
        "version",
        f"v{entry.version}",
        status=entry.status,
        error=entry.error,
        has_changes=entry.has_changes,
        created_at=entry.created_at,
    )
    children: list[dict] = []
    if entry.status == "completed":
        chart_data = _load_chart_data(project_slug, file_key, entry.version)
        children.extend(_insight_nodes(project_slug, file_key, entry.version, chart_data, cites))
        chart_group = _chart_group_node(file_key, entry.version, chart_data)
        if chart_group:
            children.append(chart_group)
        children.extend(_edit_nodes(project_slug, file_key, entry.version))
    if children:
        node["children"] = children
    return node


def _file_node(project_slug: str, manifest: FileManifest, cites: list[dict]) -> dict:
    node = _node(f"file:{manifest.file_key}", "file", manifest.display_name, file_type=manifest.file_type)
    versions = sorted(manifest.versions, key=lambda v: v.version, reverse=True)
    children = [_version_node(project_slug, manifest.file_key, entry, cites) for entry in versions]
    if children:
        node["children"] = children
    return node


def build_project_graph(project_slug: str) -> dict:
    """The project's file/version/insight tree, rooted at the project itself, plus
    the `cites` cross-links collected while walking it."""
    project = repository.get_project(project_slug)
    files = repository.list_files(project_slug)
    cites: list[dict] = []
    root = _node(f"project:{project.slug}", "project", project.name, description=project.description)
    children = [_file_node(project_slug, f, cites) for f in files]
    if children:
        root["children"] = children
    return {"root": root, "cites": cites}
