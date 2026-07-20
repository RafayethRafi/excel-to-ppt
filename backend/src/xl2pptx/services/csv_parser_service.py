"""Parse a .csv into the same ParsedWorkbook shape (a single 'Sheet1')."""

import io

import pandas as pd

from xl2pptx.services.excel_parser_service import ParsedWorkbook, SheetData, _describe_columns
from xl2pptx.core.exceptions import ParseError


def parse(data: bytes, *, sheet_name: str = "Sheet1") -> ParsedWorkbook:
    try:
        df = pd.read_csv(io.BytesIO(data))
    except Exception as e:  # noqa: BLE001
        raise ParseError(f"Could not parse CSV: {e}")

    sheet = SheetData(
        name=sheet_name,
        df=df,
        row_count=len(df),
        column_count=df.shape[1],
        columns=_describe_columns(df),
    )
    return ParsedWorkbook(sheets=[sheet])
