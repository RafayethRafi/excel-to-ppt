"""Chat transcript — one chat per project (no auth, single-user).

There is exactly one logical chat thread per project, identified by
`project_slug`, so no separate threads table is needed: the transcript is all
`chat_messages` for that slug, ordered by `created_at`. This is the durable,
user-facing history; the LangGraph checkpointer (keyed `deck-chat::<slug>`)
holds the model's separate working memory.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Index, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from xl2pptx.db.base import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    message_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_slug: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)  # user | assistant
    content: Mapped[str] = mapped_column(Text, nullable=False)
    # Artifacts an assistant turn changed: list of {artifact, file_key, version}.
    edits: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (Index("idx_message_project", "project_slug", "created_at"),)
