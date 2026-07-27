"""Agent node — answers the user and executes edit tools.

The LLM gets the project context as a system turn + trimmed thread history, with
the edit tools bound. When it calls a tool, we run that tool's apply-function
(which mutates the deck/report working copy + re-renders) and feed the result
back, looping until the model produces a final prose answer. Only that final
answer is checkpointed (tool-call machinery stays out of history). The artifacts
changed this turn are returned as `edits` so the endpoint can tell the viewer to
reload.
"""

from __future__ import annotations

from langchain_core.messages import AIMessage, SystemMessage, ToolMessage
from langchain_google_genai import ChatGoogleGenerativeAI
from langgraph.config import get_stream_writer

from xl2pptx.core.config import settings
from xl2pptx.core.loader import load_prompt
from xl2pptx.core.logging_config import get_logger
from xl2pptx.llm.workflows.edit_workflow.context import build_context
from xl2pptx.llm.workflows.edit_workflow.edit_tools import EDIT_TOOL_REGISTRY, EDIT_TOOLS
from xl2pptx.llm.workflows.edit_workflow.state import EditRecord, EditState

logger = get_logger(__name__)

HISTORY_MAX_MESSAGES = 16
MAX_TOOL_ROUNDS = 4
_TRANSIENT_MARKERS = ("503", "429", "500", "unavailable", "overloaded", "high demand")

# Frontend-facing model ids the chat selector can send → real Gemini model
# ids. An unrecognized/missing id always falls back to `settings.chat_model`
# — the client's `model` string never reaches the provider call directly.
CHAT_MODEL_CHOICES: dict[str, str] = {
    "gemini-flash": settings.chat_model,
    "gemini-pro": "gemini-3.1-pro-preview",
}

# Human-readable labels for the `model_info` SSE frames (the frontend also
# keeps its own copy for the selector UI; this is what the backend reports
# back about what actually answered).
CHAT_MODEL_LABELS: dict[str, str] = {
    settings.chat_model: "Gemini Flash",
    "gemini-3.1-pro-preview": "Gemini Pro",
    settings.GEMINI_FALLBACK_MODEL: "Gemini Flash (fallback)",
}


def resolve_chat_model(requested: str | None) -> str:
    """Map a client-supplied model id to a real Gemini model id."""
    if requested and requested in CHAT_MODEL_CHOICES:
        return CHAT_MODEL_CHOICES[requested]
    return settings.chat_model


def build_llm(model: str, *, with_tools: bool):
    llm = ChatGoogleGenerativeAI(
        model=model,
        google_api_key=settings.google_api_key,
        temperature=0.5,
        max_retries=2,
    )
    return llm.bind_tools(EDIT_TOOLS) if with_tools else llm


def _is_transient(exc: Exception) -> bool:
    msg = str(exc).lower()
    return any(m in msg for m in _TRANSIENT_MARKERS)


async def _ainvoke_with_fallback(messages, model: str, *, with_tools: bool):
    """Invoke `model`, falling back once on a transient failure.

    Returns (response, model_actually_used) so callers can report which
    model answered — not necessarily the one that was requested.
    """
    try:
        return await build_llm(model, with_tools=with_tools).ainvoke(messages), model
    except Exception as exc:  # noqa: BLE001
        fallback = settings.GEMINI_FALLBACK_MODEL
        if fallback and _is_transient(exc):
            logger.warning("Chat model %s failed (%s); falling back to %s", model, exc, fallback)
            get_stream_writer()({"model_info": {"model": fallback, "status": "fallback"}})
            return await build_llm(fallback, with_tools=with_tools).ainvoke(messages), fallback
        raise


async def _run_edit_tool(name: str, state: EditState, args: dict) -> tuple[str, EditRecord | None]:
    """Execute one edit tool; returns (result text for the model, edit record)."""
    entry = EDIT_TOOL_REGISTRY.get(name)
    if entry is None:
        return (f"Unknown tool '{name}'.", None)
    artifact, apply_fn = entry
    if not state.target or not state.target.get("file_key") or not state.target.get("version"):
        return ("No file is open, so there is nothing to edit. Ask the user to open a version.", None)

    file_key = state.target["file_key"]
    version = int(state.target["version"])
    instruction = (args or {}).get("instruction", "").strip()
    if not instruction:
        return ("Missing an instruction describing the change.", None)

    writer = get_stream_writer()
    writer({"edit_status": f"Editing the {artifact}…"})
    try:
        record = await apply_fn(
            state.project_slug, file_key, version, instruction,
            user_id=state.user_id, username=state.username,
        )
        writer({"edit_status": f"{artifact.capitalize()} updated."})
        return (f"Successfully updated the {artifact}.", EditRecord(**record))
    except Exception as e:  # noqa: BLE001 — a failed edit must not break the chat
        logger.exception("Edit tool %s failed", name)
        writer({"edit_status": f"{artifact.capitalize()} edit failed."})
        return (f"The {artifact} edit failed: {e}", None)


async def run_node(state: EditState) -> dict:
    system = load_prompt("edit_chat", "system_prompt")
    context = build_context(state.project_slug, state.target)
    context_turn = load_prompt("edit_chat", "user_prompt").format(context=context)

    messages = [
        SystemMessage(content=system + "\n\n" + context_turn),
        *state.messages[-HISTORY_MAX_MESSAGES:],
    ]

    model = resolve_chat_model(state.model)
    model_used = model
    edits: list[EditRecord] = []
    final = None
    for _ in range(MAX_TOOL_ROUNDS):
        response, model_used = await _ainvoke_with_fallback(messages, model, with_tools=True)
        tool_calls = getattr(response, "tool_calls", None) or []
        if not tool_calls:
            final = response
            break
        messages.append(response)  # the AI turn carrying the tool call(s)
        for tc in tool_calls:
            result_text, record = await _run_edit_tool(tc["name"], state, tc.get("args", {}))
            if record is not None:
                edits.append(record)
            messages.append(ToolMessage(content=result_text, tool_call_id=tc["id"]))
    else:
        # Ran out of tool rounds — ask the model for a final answer without tools.
        final, model_used = await _ainvoke_with_fallback(messages, model, with_tools=False)

    raw = getattr(final, "content", "")
    if isinstance(raw, list):
        raw = "".join(p.get("text", "") for p in raw if isinstance(p, dict))
    text = (raw or "").strip()
    if not text:
        text = "Done." if edits else "I couldn't produce a response — please try again."

    return {
        "answer": text,
        "messages": [AIMessage(content=text)],
        "edits": edits,
        "model_used": model_used,
    }
