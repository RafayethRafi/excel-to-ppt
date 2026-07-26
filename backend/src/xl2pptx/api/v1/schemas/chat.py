"""Request/response schemas for the project edit-chat."""

from typing import Optional

from pydantic import BaseModel, Field


class ChatTarget(BaseModel):
    """Which file/version/artifact the viewer has open (sent with each turn)."""

    file_key: str
    version: int
    artifact: str = "deck"  # deck | report | sheet


class ChatStreamRequest(BaseModel):
    question: str
    target: Optional[ChatTarget] = None
    # Frontend model id (see agent.CHAT_MODEL_CHOICES) — unknown/missing
    # values fall back to the configured default, never reach the provider
    # call unvalidated.
    model: Optional[str] = None


class ChatMessageOut(BaseModel):
    message_id: str
    role: str
    content: str
    edits: list = Field(default_factory=list)
    created_at: Optional[str] = None


class ChatMessagesResponse(BaseModel):
    project_slug: str
    messages: list[ChatMessageOut]
