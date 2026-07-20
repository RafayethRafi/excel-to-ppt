"""Pipeline state — one object threaded through the nodes (Growvana pattern)."""

from dataclasses import dataclass, field
from typing import Optional

from xl2pptx.services.excel_parser_service import ParsedWorkbook


@dataclass
class PipelineState:
    project_slug: str
    file_key: str
    version: int
    file_name: str        # original uploaded filename of this version
    display_name: str     # human-facing file name (stem)
    file_type: str        # xlsx | xls | csv

    # Filled as nodes run:
    workbook: Optional[ParsedWorkbook] = None
    snapshot: Optional[dict] = None
    insights: Optional[dict] = None
    change: Optional[dict] = None          # {stats, change_type, narrative} for v>=2
    chart_data: dict = field(default_factory=dict)
    deck_html: Optional[str] = None        # AI body (style + sections)

    @property
    def prev_version(self) -> Optional[int]:
        return self.version - 1 if self.version > 1 else None
