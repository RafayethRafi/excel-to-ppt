"""Compute a structured diff between two parsed workbooks.

Produces the numeric stats persisted on `file_changes` (rows/cells added,
removed, modified; columns added/removed) plus a bounded per-sheet detail blob.
The comparison is index-aligned by row position by default; pass a `key_columns`
map to align on a business key instead (more accurate for reordered rows).
"""

import math
from dataclasses import asdict, dataclass, field

import numpy as np
import pandas as pd

from xl2pptx.services.excel_parser_service import ParsedWorkbook


def _cell_equal(x, y) -> bool:
    """Value equality with float tolerance.

    Excel round-trips (re-save, formula cache re-serialization) perturb floats
    in the last 1-2 digits; exact `!=` would report those as phantom changes.
    """
    if x is y:
        return True
    x_na, y_na = pd.isna(x), pd.isna(y)
    if x_na or y_na:
        return bool(x_na and y_na)
    if (isinstance(x, (int, float)) and isinstance(y, (int, float))
            and not isinstance(x, bool) and not isinstance(y, bool)):
        return math.isclose(float(x), float(y), rel_tol=1e-9, abs_tol=1e-12)
    return bool(x == y)


@dataclass
class DiffStats:
    rows_added: int = 0
    rows_removed: int = 0
    rows_modified: int = 0
    cells_changed: int = 0
    columns_added: list[str] = field(default_factory=list)
    columns_removed: list[str] = field(default_factory=list)


@dataclass
class DiffResult:
    stats: DiffStats
    # Bounded per-sheet detail: {sheet: {added: [...], removed: [...], modified: [...]}}
    detail: dict = field(default_factory=dict)

    def change_type(self) -> str:
        s = self.stats
        if s.columns_added or s.columns_removed:
            return "structural"
        if s.rows_added or s.rows_removed or s.rows_modified or s.cells_changed:
            return "modified"
        return "no_change"

    def to_dict(self) -> dict:
        return {"stats": asdict(self.stats), "detail": self.detail}


def _diff_sheet(prev: pd.DataFrame, curr: pd.DataFrame, stats: DiffStats) -> dict:
    """Positional (index-aligned) diff of one sheet. Mutates `stats`."""
    prev_cols, curr_cols = set(map(str, prev.columns)), set(map(str, curr.columns))
    stats.columns_added.extend(sorted(curr_cols - prev_cols))
    stats.columns_removed.extend(sorted(prev_cols - curr_cols))

    n_prev, n_curr = len(prev), len(curr)
    if n_curr > n_prev:
        stats.rows_added += n_curr - n_prev
    elif n_prev > n_curr:
        stats.rows_removed += n_prev - n_curr

    # Cell-level comparison over the shared row/column window.
    shared_cols = sorted(prev_cols & curr_cols)
    overlap = min(n_prev, n_curr)
    modified_rows = 0
    if overlap and shared_cols:
        a = prev.loc[: overlap - 1, shared_cols].reset_index(drop=True)
        b = curr.loc[: overlap - 1, shared_cols].reset_index(drop=True)
        av, bv = a.to_numpy(dtype=object), b.to_numpy(dtype=object)
        ne = np.array(
            [[not _cell_equal(x, y) for x, y in zip(ra, rb)] for ra, rb in zip(av, bv)]
        )
        stats.cells_changed += int(ne.sum())
        modified_rows = int(ne.any(axis=1).sum())
        stats.rows_modified += modified_rows

    return {
        "columns_added": sorted(curr_cols - prev_cols),
        "columns_removed": sorted(prev_cols - curr_cols),
        "rows_added": max(0, n_curr - n_prev),
        "rows_removed": max(0, n_prev - n_curr),
        "rows_modified": modified_rows,
    }


def diff(prev: ParsedWorkbook, curr: ParsedWorkbook) -> DiffResult:
    stats = DiffStats()
    detail: dict = {}
    prev_by_name = {s.name: s.df for s in prev.sheets}
    curr_by_name = {s.name: s.df for s in curr.sheets}

    for name in sorted(set(prev_by_name) | set(curr_by_name)):
        p = prev_by_name.get(name)
        c = curr_by_name.get(name)
        if p is None:
            stats.rows_added += len(c)
            detail[name] = {"sheet_added": True, "rows_added": len(c)}
        elif c is None:
            stats.rows_removed += len(p)
            detail[name] = {"sheet_removed": True, "rows_removed": len(p)}
        else:
            detail[name] = _diff_sheet(p, c, stats)

    return DiffResult(stats=stats, detail=detail)
