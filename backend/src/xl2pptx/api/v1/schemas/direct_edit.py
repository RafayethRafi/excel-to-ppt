"""Request schema for a direct-manipulation (click-to-select) style edit."""

from pydantic import BaseModel, Field


class PathSegment(BaseModel):
    """One level of the structural path from the slide root down to the
    clicked element (see `services/assets/direct_edit.js`)."""

    tag: str
    nth_of_type: int = Field(..., ge=1)


class DirectStyleEditRequest(BaseModel):
    slide_index: int = Field(..., ge=0)
    element_path: list[PathSegment] = Field(..., min_length=1)
    style: dict[str, str]
