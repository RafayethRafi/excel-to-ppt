"""Turn a ParsedWorkbook into the inputs the AI + renderer need.

Three products, all deterministic (the numbers are owned by code, never the LLM):
  - build_snapshot(wb)        → metadata + per-sheet stats (persisted as snapshot.json)
  - sheet_preview_csv(sheet)  → bounded CSV text handed to the LLM for insights
  - build_chart_datasets(wb)  → {key: dataset} — the `window.__DECK_DATA` island
  - chart_catalog(datasets)   → compact list the LLM picks chart keys from
"""

import math
from typing import Any

import pandas as pd

from xl2pptx.storage.paths import slugify
from xl2pptx.services.excel_parser_service import ParsedWorkbook, SheetData

MAX_PREVIEW_ROWS = 150
MAX_CATEGORIES = 12
MAX_SERIES = 5


def _clean_num(x: Any) -> float | None:
    """Chart.js can't take NaN/inf/None — coerce to a float or None (rendered as gap)."""
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def build_snapshot(wb: ParsedWorkbook) -> dict:
    """Metadata + light stats per sheet. Persisted to snapshot.json and used for diffing."""
    sheets = []
    for s in wb.sheets:
        numeric = s.df.select_dtypes("number")
        stats = {}
        if not numeric.empty:
            desc = numeric.describe().to_dict()
            stats = {col: {k: _clean_num(v) for k, v in vals.items()} for col, vals in desc.items()}
        sheets.append(
            {
                "name": s.name,
                "row_count": s.row_count,
                "column_count": s.column_count,
                "columns": s.columns,
                "null_counts": {str(c): int(s.df[c].isna().sum()) for c in s.df.columns},
                "numeric_stats": stats,
            }
        )
    return {"sheet_count": wb.sheet_count, "total_rows": wb.total_rows, "sheets": sheets}


def sheet_preview_csv(sheet: SheetData, max_rows: int = MAX_PREVIEW_ROWS) -> str:
    return sheet.df.head(max_rows).to_csv(index=False)


def _categorical_col(df: pd.DataFrame) -> str | None:
    """Pick a label column: first datetime, else first non-numeric, else None (use row index)."""
    for c in df.columns:
        if pd.api.types.is_datetime64_any_dtype(df[c]):
            return c
    for c in df.columns:
        if not pd.api.types.is_numeric_dtype(df[c]):
            return c
    return None


def build_chart_datasets(wb: ParsedWorkbook) -> dict[str, dict]:
    """One dataset per sheet (numeric columns as series over a label column), plus a
    pie variant when a single numeric column has few rows. Keys are stable slugs."""
    out: dict[str, dict] = {}
    for s in wb.sheets:
        df = s.df.head(MAX_CATEGORIES)
        numeric_cols = list(df.select_dtypes("number").columns)[:MAX_SERIES]
        if not numeric_cols:
            continue
        label_col = _categorical_col(s.df)
        if label_col is not None and label_col in df.columns:
            categories = [str(v) for v in df[label_col].tolist()]
        else:
            categories = [str(i + 1) for i in range(len(df))]

        skey = slugify(s.name) or "sheet"
        is_time = label_col is not None and pd.api.types.is_datetime64_any_dtype(s.df[label_col])
        series = [
            {"name": str(c), "values": [_clean_num(v) for v in df[c].tolist()]}
            for c in numeric_cols
        ]
        out[skey] = {
            "type": "line" if is_time else "bar",
            "label": f"{s.name}: {', '.join(str(c) for c in numeric_cols)}",
            "sheet": s.name,
            "categories": categories,
            "series": series,
        }
        # Pie option: single metric, few slices.
        if len(numeric_cols) == 1 and len(categories) <= 8:
            out[f"{skey}-share"] = {
                "type": "pie",
                "label": f"{s.name}: {numeric_cols[0]} share",
                "sheet": s.name,
                "categories": categories,
                "series": [series[0]],
            }
    return out


def chart_catalog(datasets: dict[str, dict]) -> list[dict]:
    """Compact catalog the LLM chooses from — no full data, just shape + a small sample."""
    catalog = []
    for key, d in datasets.items():
        catalog.append(
            {
                "key": key,
                "type": d["type"],
                "label": d["label"],
                "sheet": d["sheet"],
                "categories_sample": d["categories"][:5],
                "series_names": [s["name"] for s in d["series"]],
                "n_points": len(d["categories"]),
            }
        )
    return catalog
