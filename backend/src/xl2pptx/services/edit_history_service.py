"""Undo history for chat edits to the app-created artifacts (deck / report).

Each successful chat edit snapshots the resulting edited fileset into
``edited/history/{artifact}/{n}/``, so edits form a stack we can pop one at a
time ("discard latest change") or clear entirely ("discard all changes"). The
live edited files under ``edited/`` are always a copy of the newest snapshot; the
pipeline originals are never touched, so emptying the stack reverts to them.

The uploaded spreadsheet is never edited and has no history here.
"""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Optional

from xl2pptx.storage import paths
from xl2pptx.storage.manifests import read_json, utc_now_iso, write_data

# The files (and sub-dirs) that make up each artifact's edited working copy.
_ARTIFACT_FILES = {
    "deck": ["deck.html", "deck_body.html", "deck.pptx"],
    "report": ["report.html", "report.pdf"],
}
_ARTIFACT_DIRS = {
    "deck": ["slides"],
    "report": [],
}

ARTIFACTS = tuple(_ARTIFACT_FILES)


def is_artifact(artifact: str) -> bool:
    return artifact in _ARTIFACT_FILES


def _history_dir(project_slug: str, file_key: str, version: int, artifact: str) -> Path:
    return paths.edited_dir(project_slug, file_key, version) / "history" / artifact


def _snapshot_indices(hist: Path) -> list[int]:
    """Sorted numeric snapshot ids present under a history dir (the edit stack)."""
    if not hist.exists():
        return []
    return sorted(int(c.name) for c in hist.iterdir() if c.is_dir() and c.name.isdigit())


def edit_count(project_slug: str, file_key: str, version: int, artifact: str) -> int:
    """How many chat edits are currently applied to this artifact (stack depth)."""
    if not is_artifact(artifact):
        return 0
    return len(_snapshot_indices(_history_dir(project_slug, file_key, version, artifact)))


def edit_counts(project_slug: str, file_key: str, version: int) -> dict[str, int]:
    return {a: edit_count(project_slug, file_key, version, a) for a in _ARTIFACT_FILES}


def _copy_artifact(src_dir: Path, dst_dir: Path, artifact: str) -> None:
    """Copy an artifact's files + sub-dirs from ``src_dir`` into ``dst_dir``."""
    dst_dir.mkdir(parents=True, exist_ok=True)
    for name in _ARTIFACT_FILES[artifact]:
        src = src_dir / name
        if src.exists():
            shutil.copy2(src, dst_dir / name)
    for name in _ARTIFACT_DIRS[artifact]:
        src, dst = src_dir / name, dst_dir / name
        if dst.exists():
            shutil.rmtree(dst)
        if src.exists():
            shutil.copytree(src, dst)


def _clear_artifact(ed: Path, artifact: str) -> None:
    """Remove an artifact's live edited files + sub-dirs (revert to the original)."""
    for name in _ARTIFACT_FILES[artifact]:
        (ed / name).unlink(missing_ok=True)
    for name in _ARTIFACT_DIRS[artifact]:
        d = ed / name
        if d.exists():
            shutil.rmtree(d)


def snapshot_after_edit(
    project_slug: str,
    file_key: str,
    version: int,
    artifact: str,
    *,
    user_id: str | None = None,
    username: str | None = None,
    source: str = "chat",
) -> int:
    """Push the just-written edited artifact onto the stack. Returns the new count.

    `user_id`/`username` (whoever's chat turn triggered this edit) are recorded
    in a `meta.json` sidecar alongside the snapshot — the undo stack is otherwise
    pure file copies, so this is the only place "who made this change" lives.
    `source` distinguishes a chat-driven rewrite from a direct-manipulation style
    edit (`direct_edit_service`); defaults to "chat" for the existing call sites.
    """
    if not is_artifact(artifact):
        return 0
    ed = paths.edited_dir(project_slug, file_key, version)
    hist = _history_dir(project_slug, file_key, version, artifact)
    indices = _snapshot_indices(hist)
    nxt = (indices[-1] + 1) if indices else 1
    snapshot_dir = hist / str(nxt)
    _copy_artifact(ed, snapshot_dir, artifact)
    write_data(snapshot_dir / "meta.json", {
        "user_id": user_id, "username": username, "created_at": utc_now_iso(),
        "source": source,
    })
    return nxt


def latest_edit_meta(project_slug: str, file_key: str, version: int, artifact: str) -> Optional[dict]:
    """Who/when for the most recent applied edit on this artifact, or None."""
    if not is_artifact(artifact):
        return None
    hist = _history_dir(project_slug, file_key, version, artifact)
    indices = _snapshot_indices(hist)
    if not indices:
        return None
    meta_path = hist / str(indices[-1]) / "meta.json"
    if not meta_path.exists():
        return None
    try:
        return read_json(meta_path)
    except Exception:  # noqa: BLE001
        return None


def undo_last(project_slug: str, file_key: str, version: int, artifact: str) -> int:
    """Discard the latest change: pop the top snapshot and restore the one below
    (or revert to the original when the stack empties). Returns the new count."""
    if not is_artifact(artifact):
        return 0
    ed = paths.edited_dir(project_slug, file_key, version)
    hist = _history_dir(project_slug, file_key, version, artifact)
    indices = _snapshot_indices(hist)
    if not indices:
        return 0
    shutil.rmtree(hist / str(indices[-1]), ignore_errors=True)
    remaining = indices[:-1]
    if remaining:
        _copy_artifact(hist / str(remaining[-1]), ed, artifact)
    else:
        _clear_artifact(ed, artifact)
        shutil.rmtree(hist, ignore_errors=True)
    return len(remaining)


def discard_all(project_slug: str, file_key: str, version: int, artifact: str) -> int:
    """Discard every change: revert the artifact to the original, drop the stack."""
    if not is_artifact(artifact):
        return 0
    ed = paths.edited_dir(project_slug, file_key, version)
    _clear_artifact(ed, artifact)
    shutil.rmtree(_history_dir(project_slug, file_key, version, artifact), ignore_errors=True)
    return 0
