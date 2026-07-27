"""Builds a nested project → file → version → insight/chart/edit tree, plus
`cites` cross-links from an insight to the chart dataset it's grounded in.

This walks the same manifests + artifacts `llm/workflows/edit_workflow/context.py`
already reads to brief the chat agent, but keeps the full hierarchy as nodes
instead of flattening it to a text block — the tree backs the frontend's
knowledge-graph explorer (click a node, reveal its children).
"""

from __future__ import annotations

from typing import Any, Optional

from xl2pptx.core.exceptions import NotFoundError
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


def _load_changes(project_slug: str, file_key: str, version: int) -> Optional[dict]:
    path = paths.artifact_path(project_slug, file_key, version, "changes.json")
    if not path.exists():
        return None
    try:
        return read_json(path)
    except Exception:  # noqa: BLE001
        return None


def _changed_sheet_kinds(changes: dict) -> dict[str, str]:
    """slug(sheet name) -> 'new' | 'removed' | 'modified', from changes.json's
    `detail` (already computed by diff_service — no new comparison here).
    Sheets with a diff of all-zeros are omitted (nothing to badge)."""
    kinds: dict[str, str] = {}
    for sheet_name, d in (changes.get("detail") or {}).items():
        if not isinstance(d, dict):
            continue
        slug = paths.slugify(sheet_name)
        if d.get("sheet_added"):
            kinds[slug] = "new"
        elif d.get("sheet_removed"):
            kinds[slug] = "removed"
        elif any(d.get(k) for k in ("rows_added", "rows_removed", "rows_modified", "columns_added", "columns_removed")):
            kinds[slug] = "modified"
    return kinds


def _chart_change_kind(chart_key: str, changed_kinds: dict[str, str]) -> Optional[str]:
    """Chart keys include a `-share` pie variant of the same sheet — fall back to
    the base sheet's kind for it, since it's derived from the same data."""
    if chart_key in changed_kinds:
        return changed_kinds[chart_key]
    if chart_key.endswith("-share"):
        return changed_kinds.get(chart_key[: -len("-share")])
    return None


def _insight_nodes(
    project_slug: str,
    file_key: str,
    version: int,
    chart_data: dict,
    cites: list[dict],
    changed_kinds: dict[str, str],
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
        sheet_name = sheet.get("sheet", f"Sheet {s_idx + 1}")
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
            sheet_id, "sheet", sheet_name,
            summary=sheet.get("summary"),
            change_kind=changed_kinds.get(paths.slugify(sheet_name)),
        )
        if children:
            node["children"] = children
        nodes.append(node)
    return nodes


def _chart_group_node(
    file_key: str, version: int, chart_data: dict, changed_kinds: dict[str, str]
) -> Optional[dict]:
    """A single 'Chart data' node grouping every chart dataset for this version."""
    if not chart_data:
        return None
    children = [
        _node(
            f"chart:{file_key}:{version}:{key}", "chart", d.get("label") or key,
            chart_key=key, change_kind=_chart_change_kind(key, changed_kinds),
        )
        for key, d in chart_data.items()
    ]
    node = _node(f"charts:{file_key}:{version}", "chart-group", "Chart data")
    node["children"] = children
    return node


def _change_node(file_key: str, version: int, changes: dict) -> dict:
    """Surfaces the already-computed `changes.json` (code-authoritative stats +
    the AI's narrative) as a node of its own — no new computation."""
    stats = changes.get("stats") or {}
    return _node(
        f"change:{file_key}:{version}",
        "change",
        f"Changed since v{changes.get('from_version')}",
        narrative=changes.get("narrative"),
        rows_added=stats.get("rows_added"),
        rows_removed=stats.get("rows_removed"),
        rows_modified=stats.get("rows_modified"),
        cells_changed=stats.get("cells_changed"),
        columns_added=stats.get("columns_added") or None,
        columns_removed=stats.get("columns_removed") or None,
    )


def _edit_nodes(project_slug: str, file_key: str, version: int) -> list[dict]:
    """One node per artifact (deck/report) that has at least one applied chat
    edit, with who/when the most recent one was made (see edit_history_service's
    meta.json sidecar — absent for edits applied before that field existed)."""
    counts = edit_history_service.edit_counts(project_slug, file_key, version)
    nodes = []
    for artifact, count in counts.items():
        if not count:
            continue
        last = edit_history_service.latest_edit_meta(project_slug, file_key, version, artifact) or {}
        nodes.append(_node(
            f"edit:{file_key}:{version}:{artifact}",
            "edit",
            f"{count} {artifact} edit{'s' if count != 1 else ''}",
            artifact=artifact,
            count=count,
            last_by=last.get("username"),
            last_at=last.get("created_at"),
        ))
    return nodes


def _version_node(project_slug: str, file_key: str, entry, cites: list[dict]) -> dict:
    node = _node(
        f"version:{file_key}:{entry.version}",
        "version",
        f"v{entry.version}",
        status=entry.status,
        error=entry.error,
        has_changes=entry.has_changes,
        created_at=entry.created_at,
        uploaded_by=entry.uploaded_by_username,
    )
    children: list[dict] = []
    if entry.status == "completed":
        chart_data = _load_chart_data(project_slug, file_key, entry.version)
        changes = _load_changes(project_slug, file_key, entry.version) if entry.has_changes else None
        changed_kinds = _changed_sheet_kinds(changes) if changes else {}
        children.extend(
            _insight_nodes(project_slug, file_key, entry.version, chart_data, cites, changed_kinds)
        )
        chart_group = _chart_group_node(file_key, entry.version, chart_data, changed_kinds)
        if chart_group:
            children.append(chart_group)
        if changes:
            children.append(_change_node(file_key, entry.version, changes))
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


def build_version_graph(project_slug: str, file_key: str, version: int) -> dict:
    """One version's sheet/insight/chart/edit tree, rooted at the version itself —
    for the per-version graph tab. No project/file wrapper: the page calling this
    is already scoped to exactly this file+version."""
    manifest = repository.get_file(project_slug, file_key)
    entry = manifest.version(version)
    if entry is None:
        raise NotFoundError("Version", f"{file_key}/v{version}")
    cites: list[dict] = []
    root = _version_node(project_slug, file_key, entry, cites)
    return {"root": root, "cites": cites}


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
