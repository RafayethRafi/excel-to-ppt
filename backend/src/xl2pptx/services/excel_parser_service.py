"""Parse .xlsx/.xls into normalized in-memory tables + metadata.

Each sheet becomes a pandas DataFrame; `SheetData` bundles the frame with the
lightweight metadata persisted on `file_versions` (row/col counts, column dtypes).
"""

import io
import zipfile
from dataclasses import dataclass, field

import pandas as pd

from xl2pptx.core.exceptions import ParseError


def _non_xlsx_zip_reason(data: bytes) -> str | None:
    """If `data` is a zip that is NOT a real `.xlsx`, return a user-facing reason.

    An `.xlsx` is an OOXML zip that always contains `[Content_Types].xml`. Files
    from Apple Numbers (`Index/*.iwa`) or LibreOffice (`content.xml`) are also
    zips but not Excel workbooks — without this check pandas/openpyxl fail with a
    cryptic `'io.excel.zip.reader'` / missing-`[Content_Types].xml` error. Returns
    None for a genuine `.xlsx` (or anything that isn't a readable zip) so the
    normal reader runs.
    """
    try:
        names = set(zipfile.ZipFile(io.BytesIO(data)).namelist())
    except zipfile.BadZipFile:
        return None
    if "[Content_Types].xml" in names:
        return None  # genuine OOXML — let the engine read it
    if any(n.startswith("Index/") and n.endswith(".iwa") for n in names):
        return (
            "This looks like an Apple Numbers document, not an Excel .xlsx file. "
            "In Numbers, choose File → Export To → Excel…, then upload the .xlsx."
        )
    if "mimetype" in names or "content.xml" in names:
        return (
            "This looks like an OpenDocument spreadsheet (.ods), not an Excel "
            ".xlsx file. Save it as .xlsx (or export to CSV) and upload again."
        )
    return (
        "This file is a zip archive but not a valid Excel .xlsx workbook (no "
        "[Content_Types].xml). Please upload a real .xlsx, .xls, or .csv file."
    )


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
    # A zip that isn't OOXML (Apple Numbers, ODS, …) can't be read as Excel — fail
    # early with a clear, actionable message instead of a cryptic pandas error.
    if data[:2] == b"PK":
        reason = _non_xlsx_zip_reason(data)
        if reason:
            raise ParseError(reason)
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
