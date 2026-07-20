"""Smoke tests for the health endpoints and the diff engine."""

import pandas as pd

from xl2pptx.services.diff_service import diff
from xl2pptx.services.excel_parser_service import ParsedWorkbook, SheetData


async def test_root_ok(client):
    resp = await client.get("/")
    assert resp.status_code == 200
    assert resp.json()["status"] == "healthy"


async def test_health_ok(client):
    resp = await client.get("/api/v1/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "healthy"


def _wb(df: pd.DataFrame) -> ParsedWorkbook:
    return ParsedWorkbook(
        sheets=[SheetData(name="Sheet1", df=df, row_count=len(df), column_count=df.shape[1])]
    )


def test_diff_detects_modified_cell():
    before = _wb(pd.DataFrame({"a": [1, 2, 3], "b": [4, 5, 6]}))
    after = _wb(pd.DataFrame({"a": [1, 2, 99], "b": [4, 5, 6]}))
    result = diff(before, after)
    assert result.stats.cells_changed == 1
    assert result.change_type() == "modified"


def test_diff_detects_added_column():
    before = _wb(pd.DataFrame({"a": [1, 2]}))
    after = _wb(pd.DataFrame({"a": [1, 2], "b": [3, 4]}))
    result = diff(before, after)
    assert result.stats.columns_added == ["b"]
    assert result.change_type() == "structural"


def test_diff_no_change():
    df = pd.DataFrame({"a": [1, 2, 3]})
    result = diff(_wb(df.copy()), _wb(df.copy()))
    assert result.change_type() == "no_change"


def test_diff_ignores_float_roundtrip_noise():
    # Excel re-saves perturb the last float digits; that must not count as a change.
    before = _wb(pd.DataFrame({"a": [0.028037383177570208, 61.445871559633034]}))
    after = _wb(pd.DataFrame({"a": [0.02803738317757021, 61.44587155963303]}))
    result = diff(before, after)
    assert result.change_type() == "no_change"

    real = _wb(pd.DataFrame({"a": [0.0281, 61.445871559633034]}))
    assert diff(before, real).stats.cells_changed == 1
