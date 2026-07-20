"""Changes node (v>=2 only) — code diffs the two versions (authoritative),
Gemini only narrates the result (changes.json)."""

import json
from dataclasses import asdict

from xl2pptx.core.logging_config import get_logger
from xl2pptx.core.loader import load_prompt
from xl2pptx.llm.workflows.deck_workflow.nodes.parse import parse_workbook
from xl2pptx.llm.workflows.deck_workflow.state import PipelineState
from xl2pptx.services import diff_service, gemini_service
from xl2pptx.storage import paths, repository
from xl2pptx.storage.manifests import read_file_manifest, write_data

logger = get_logger(__name__)


async def summarize_changes(*, file_name: str, from_v: int, to_v: int, diff: dict) -> str:
    system = load_prompt("deck/change_summary", "system_prompt")
    user = load_prompt("deck/change_summary", "user_prompt").format(
        file_name=file_name,
        from_v=from_v,
        to_v=to_v,
        diff_json=json.dumps(diff, default=str)[:20000],
    )
    return (await gemini_service.generate_text(system, user, temperature=0.4)).strip()


async def changes_node(state: PipelineState) -> None:
    """v>=2 only: diff against the previous version and narrate the change."""
    if state.prev_version is None:
        return
    manifest = read_file_manifest(paths.file_manifest_path(state.project_slug, state.file_key))
    prev_entry = manifest.version(state.prev_version) if manifest else None
    if prev_entry is None:
        logger.warning(f"{state.file_key}: no v{state.prev_version} to diff against")
        return

    prev_src = paths.source_path(
        state.project_slug, state.file_key, state.prev_version, prev_entry.original_filename
    )
    prev_wb = parse_workbook(prev_entry.file_type, prev_src.read_bytes())
    result = diff_service.diff(prev_wb, state.workbook)

    stats = {**asdict(result.stats), "change_type": result.change_type()}
    narrative = await summarize_changes(
        file_name=state.display_name,
        from_v=state.prev_version,
        to_v=state.version,
        diff=result.to_dict(),
    )
    state.change = {"stats": stats, "narrative": narrative}

    write_data(
        paths.artifact_path(state.project_slug, state.file_key, state.version, "changes.json"),
        {"from_version": state.prev_version, "to_version": state.version, **result.to_dict(),
         "narrative": narrative},
    )
    repository.mark_artifact(state.project_slug, state.file_key, state.version, artifact="changes")
