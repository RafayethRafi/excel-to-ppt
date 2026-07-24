"""Edit tools the chat agent may call to change the app-created files.

Unlike blackbox365's generative-UI tools (which only *describe* a component),
these tools EXECUTE server-side: each has an async apply-function that mutates the
deck/report working copy and re-renders it. The LLM supplies only the natural
-language `instruction`; the target file/version comes from chat state, and the
apply-functions enforce the guardrails (numbers are code-owned; the uploaded
spreadsheet is never touched).

To add a tool: define its schema (the docstring + field descriptions ARE the
model's instructions), register it in EDIT_TOOL_REGISTRY, and add a matching
apply-function.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

from xl2pptx.services import deck_edit_service, report_edit_service


class EditDeck(BaseModel):
    """Edit the slide deck (the .pptx / slides) of the file the user has open.

    Call this whenever the user asks to change the DECK or SLIDES — wording,
    titles, order, layout, theme, colors, emphasis, etc. Describe the change
    faithfully and completely in `instruction`; the deck is re-rendered from the
    edited markup. You cannot change any number or chart value.
    """

    instruction: str = Field(
        ..., description="The change to make to the deck, in plain language."
    )


class EditReport(BaseModel):
    """Edit the PDF analysis report of the file the user has open.

    Call this whenever the user asks to change the REPORT — reword the summary,
    restructure sections, retitle, restyle. You cannot change any number or
    statistic.
    """

    instruction: str = Field(
        ..., description="The change to make to the report, in plain language."
    )


# Tool name (schema class name) -> (artifact, apply-function).
EDIT_TOOL_REGISTRY = {
    "EditDeck": ("deck", deck_edit_service.apply_deck_edit),
    "EditReport": ("report", report_edit_service.apply_report_edit),
}

# Bound to the agent LLM via `.bind_tools(...)`.
EDIT_TOOLS = [EditDeck, EditReport]
