"""Structured-output schemas for the sheet-insights node."""

from typing import Optional

from pydantic import BaseModel, Field


class Insight(BaseModel):
    title: str = Field(description="Punchy headline, e.g. 'Revenue up 24% QoQ'.")
    detail: str = Field(description="One sentence citing the actual numbers.")
    source_key: Optional[str] = Field(
        default=None,
        description=(
            "The chart-catalog `key` this insight is grounded in, if one of the "
            "provided chart datasets covers the same numbers. Omit if none apply."
        ),
    )


class SheetInsights(BaseModel):
    sheet: str
    summary: str
    insights: list[Insight] = Field(default_factory=list)


class DeckInsights(BaseModel):
    overall_summary: str
    sheets: list[SheetInsights] = Field(default_factory=list)
