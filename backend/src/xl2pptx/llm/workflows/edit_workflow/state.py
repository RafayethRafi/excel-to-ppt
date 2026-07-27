"""LangGraph state for the project edit-chat workflow.

One chat per project (keyed `deck-chat::<project_slug>` in the checkpointer). The
agent answers questions and — from M3 — calls edit tools that mutate the deck /
report working copies. `edits` records what an assistant turn changed so the
endpoint can tell the frontend which viewer to reload.
"""

from typing import Annotated, Optional

from langgraph.graph.message import add_messages
from pydantic import BaseModel, Field


class EditRecord(BaseModel):
    """One app-created artifact changed by an assistant turn."""

    artifact: str  # deck | report
    file_key: str
    version: int


class EditState(BaseModel):
    """Full state for the edit-chat workflow."""

    messages: Annotated[list, add_messages] = []

    # The project boundary (also the checkpoint thread id).
    project_slug: str

    # The current turn's message.
    question: str = ""

    # Which file/version/artifact the viewer has open, passed each turn so the
    # agent edits the thing the user is looking at. {file_key, version, artifact}.
    target: Optional[dict] = None

    # Whoever sent this turn — attributed onto any edit it triggers (see
    # edit_history_service.snapshot_after_edit's meta.json sidecar).
    user_id: Optional[str] = None
    username: Optional[str] = None

    # Frontend-facing model id requested for this turn (see agent.py's
    # CHAT_MODEL_CHOICES); resolved to a real Gemini model id inside the node.
    model: Optional[str] = None

    # The assistant's reply for this turn.
    answer: str = ""

    # Artifacts changed THIS turn (plain overwrite — no `add` reducer, so stale
    # edits never leak across turns via the checkpointer).
    edits: list[EditRecord] = Field(default_factory=list)

    # The real Gemini model id that actually answered this turn (may differ
    # from the request if a transient failure triggered the fallback model).
    model_used: str = ""
