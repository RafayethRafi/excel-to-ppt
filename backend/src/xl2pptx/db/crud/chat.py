"""CRUD for the per-project chat transcript (`chat_messages`).

Methods take `db: AsyncSession` and DO NOT commit — the caller (endpoint
dependency or the SSE generator's explicit session) owns the transaction.
"""

from typing import Optional, Sequence

from sqlalchemy import delete as sa_delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from xl2pptx.core.logging_config import get_logger
from xl2pptx.db.models.chat import ChatMessage

logger = get_logger(__name__)


class CRUDChat:
    async def add_message(
        self,
        db: AsyncSession,
        project_slug: str,
        role: str,
        content: str,
        edits: Optional[list] = None,
    ) -> ChatMessage:
        msg = ChatMessage(
            project_slug=project_slug,
            role=role,
            content=content,
            edits=edits or [],
        )
        db.add(msg)
        await db.flush()
        return msg

    async def list_messages(
        self, db: AsyncSession, project_slug: str, limit: int = 500
    ) -> Sequence[ChatMessage]:
        """The project's transcript, oldest first."""
        result = await db.execute(
            select(ChatMessage)
            .where(ChatMessage.project_slug == project_slug)
            .order_by(ChatMessage.created_at.asc())
            .limit(limit)
        )
        return result.scalars().all()

    async def clear(self, db: AsyncSession, project_slug: str) -> int:
        """Delete a project's transcript rows; returns how many were removed."""
        result = await db.execute(
            sa_delete(ChatMessage).where(ChatMessage.project_slug == project_slug)
        )
        return result.rowcount or 0


crud_chat = CRUDChat()
