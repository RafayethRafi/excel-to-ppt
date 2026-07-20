"""Parse .xlsx/.xls into normalized in-memory tables + metadata.

Each sheet becomes a pandas DataFrame; `SheetData` bundles the frame with the
lightweight metadata persisted on `file_versions` (row/col counts, column dtypes).
"""

import io
from dataclasses import dataclass, field

import pandas as pd

from xl2pptx.core.exceptions import ParseError


@dataclass
class SheetData:
    name: str
    df: pd.DataFrame
    row_count: int
    column_count: int
    columns: list[dict] = field(default_factory=list)  # [{name, dtype}, ...]


@dataclass
class ParsedWorkbook:
    sheets: list[SheetData]

    @property
    def sheet_count(self) -> int:
        return len(self.sheets)

    @property
    def total_rows(self) -> int:
        return sum(s.row_count for s in self.sheets)

    def columns_manifest(self) -> dict:
        """{sheet_name: [{name, dtype}, ...]} — persisted to file_versions.columns."""
        return {s.name: s.columns for s in self.sheets}


def _describe_columns(df: pd.DataFrame) -> list[dict]:
    return [{"name": str(c), "dtype": str(df[c].dtype)} for c in df.columns]


def parse(data: bytes, *, engine: str | None = None) -> ParsedWorkbook:
    """Parse an Excel workbook from bytes. `engine=None` lets pandas pick
    (openpyxl for .xlsx, xlrd for legacy .xls)."""
    try:
        frames = pd.read_excel(io.BytesIO(data), sheet_name=None, engine=engine)
    except Exception as e:  # noqa: BLE001
        raise ParseError(f"Could not parse Excel workbook: {e}")

    sheets = [
        SheetData(
            name=name,
            df=df,
            row_count=len(df),
            column_count=df.shape[1],
            columns=_describe_columns(df),
        )
        for name, df in frames.items()
    ]
    return ParsedWorkbook(sheets=sheets)
