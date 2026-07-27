"""Project edit-chat API — SSE streaming + transcript.

One chat per project, scoped by project membership (read can view the
transcript, write can send messages / clear it). `POST
/projects/{slug}/chat/stream` runs the edit LangGraph and multiplexes its
output into SSE frames:

  - `ai_message_token`  one token of the assistant's reply (streamed live)
  - `model_info`        which model is/was used this turn (requested up
                         front, or a fallback notice mid-turn)
  - `edit_status`       live progress while an edit tool runs/re-renders
  - `preview_updated`   an artifact changed → the viewer should reload (M3+)
  - `done`              turn summary (answer + edits + model_used)
  - `error`             the generator blew up / chat is unavailable

Transcript rows live in Postgres (`chat_messages`, keyed by project_slug); the
model's working memory lives in the LangGraph checkpointer
(`deck-chat::<slug>`). DB work is gated by settings.DB_SAVE — when the DB is off
the endpoint returns a friendly error frame instead of crashing.
"""

import json

from fastapi import APIRouter, Body, Depends, Request
from fastapi.responses import StreamingResponse
from langchain_core.messages import AIMessageChunk, HumanMessage
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

from xl2pptx.api.v1.schemas.chat import (
    ChatMessageOut,
    ChatMessagesResponse,
    ChatStreamRequest,
)
from xl2pptx.core.deps import get_current_user, require_project_role
from xl2pptx.core.logging_config import get_logger
from xl2pptx.db.crud.chat import crud_chat
from xl2pptx.db.models.user import User
from xl2pptx.db.session import AsyncSessionLocal
from xl2pptx.llm.utils.checkpoint_serde import xl2pptx_serde
from xl2pptx.llm.workflows.edit_workflow.graph import build_graph
from xl2pptx.llm.workflows.edit_workflow.nodes.agent import (
    CHAT_MODEL_LABELS,
    resolve_chat_model,
)
from xl2pptx.storage.manifests import ProjectManifest

logger = get_logger(__name__)

router = APIRouter()

_read = require_project_role("read")
_write = require_project_role("write")


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload)}\n\n"


@router.get("/{slug}/chat/messages", response_model=ChatMessagesResponse)
async def get_chat_messages(slug: str, _project: ProjectManifest = Depends(_read)):
    """The project's chat transcript (oldest first)."""
    async with AsyncSessionLocal() as db:
        rows = await crud_chat.list_messages(db, slug)
        return ChatMessagesResponse(
            project_slug=slug,
            messages=[
                ChatMessageOut(
                    message_id=str(m.message_id),
                    role=m.role,
                    content=m.content,
                    edits=m.edits or [],
                    created_at=m.created_at.isoformat() if m.created_at else None,
                )
                for m in rows
            ],
        )


@router.delete("/{slug}/chat")
async def clear_chat(slug: str, request: Request, _project: ProjectManifest = Depends(_write)):
    """Clear the project's transcript + checkpointed working memory."""
    async with AsyncSessionLocal() as db:
        removed = await crud_chat.clear(db, slug)
        await db.commit()
    db_manager = getattr(request.app.state, "db_manager", None)
    if db_manager is not None:
        try:
            async with db_manager.get_connection() as conn:
                saver = AsyncPostgresSaver(conn, serde=xl2pptx_serde)
                await saver.adelete_thread(f"deck-chat::{slug}")
        except Exception as e:  # noqa: BLE001
            logger.warning(f"Checkpoint cleanup for {slug} failed: {e}")
    return {"cleared": True, "removed": removed}


@router.post("/{slug}/chat/stream")
async def chat_stream(
    slug: str,
    request: Request,
    body: ChatStreamRequest = Body(...),
    _project: ProjectManifest = Depends(_write),
    current_user: User = Depends(get_current_user),
):
    """Stream one edit-chat turn via SSE."""
    question = body.question
    target = body.target.model_dump() if body.target else None
    model = resolve_chat_model(body.model)

    db_manager = getattr(request.app.state, "db_manager", None)

    async def event_stream():
        if db_manager is None:
            yield _sse({"type": "error", "message": "Chat is unavailable (database not configured)."})
            return

        yield _sse({
            "type": "model_info",
            "model": model,
            "label": CHAT_MODEL_LABELS.get(model, model),
            "status": "using",
        })

        # Persist the user's message up front (own session — outside DI scope).
        try:
            async with AsyncSessionLocal() as db:
                await crud_chat.add_message(db, slug, role="user", content=question)
                await db.commit()
        except Exception as e:  # noqa: BLE001 — history write must not kill the turn
            logger.error(f"Persisting user message failed: {e}", exc_info=True)

        answer = ""
        edits: list = []
        try:
            async with db_manager.get_connection() as conn:
                checkpointer = AsyncPostgresSaver(conn, serde=xl2pptx_serde)
                graph = build_graph(checkpointer=checkpointer)
                config = {"configurable": {"thread_id": f"deck-chat::{slug}"}}
                turn_input = {
                    "project_slug": slug,
                    "question": question,
                    "target": target,
                    "model": model,
                    "user_id": str(current_user.id),
                    "username": current_user.username,
                    "messages": [HumanMessage(content=question)],
                }

                async for mode, chunk in graph.astream(
                    turn_input, config=config, stream_mode=["messages", "custom"]
                ):
                    if mode == "messages":
                        msg, metadata = chunk
                        if not isinstance(msg, AIMessageChunk):
                            continue
                        if metadata.get("langgraph_node") != "agent":
                            continue
                        raw = getattr(msg, "content", "")
                        if isinstance(raw, list):
                            raw = "".join(p.get("text", "") for p in raw if isinstance(p, dict))
                        if raw:
                            yield _sse({"type": "ai_message_token", "content": raw})
                    elif mode == "custom":
                        if "edit_status" in (chunk or {}):
                            yield _sse({"type": "edit_status", "message": chunk["edit_status"]})
                        elif "model_info" in (chunk or {}):
                            info = chunk["model_info"]
                            yield _sse({
                                "type": "model_info",
                                "model": info.get("model"),
                                "label": CHAT_MODEL_LABELS.get(info.get("model"), info.get("model")),
                                "status": info.get("status"),
                            })

                final = await graph.aget_state(config)
                values = dict(final.values) if final and final.values else {}

            answer = values.get("answer", "")
            model_used = values.get("model_used", model)
            edits = [
                e.model_dump() if hasattr(e, "model_dump") else e
                for e in values.get("edits", []) or []
            ]

            # Tell the viewer which artifact(s) to reload (M3+).
            for e in edits:
                yield _sse({
                    "type": "preview_updated",
                    "artifact": e.get("artifact"),
                    "file_key": e.get("file_key"),
                    "version": e.get("version"),
                })

            # Persist the assistant turn.
            try:
                async with AsyncSessionLocal() as db:
                    await crud_chat.add_message(
                        db, slug, role="assistant", content=answer, edits=edits
                    )
                    await db.commit()
            except Exception as e:  # noqa: BLE001
                logger.error(f"Persisting assistant message failed: {e}", exc_info=True)

            yield _sse({
                "type": "done",
                "answer": answer,
                "edits": edits,
                "model": model_used,
                "model_label": CHAT_MODEL_LABELS.get(model_used, model_used),
            })
        except Exception as e:  # noqa: BLE001
            logger.error(f"Chat stream failed: {e}", exc_info=True)
            yield _sse({"type": "error", "message": str(e)})

    return StreamingResponse(event_stream(), media_type="text/event-stream")
