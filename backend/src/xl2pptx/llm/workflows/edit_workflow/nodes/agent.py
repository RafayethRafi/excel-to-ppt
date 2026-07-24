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


async def _ainvoke_with_fallback(messages, *, with_tools: bool):
    """Invoke the primary chat model, falling back once on a transient failure."""
    try:
        return await build_llm(settings.chat_model, with_tools=with_tools).ainvoke(messages)
    except Exception as exc:  # noqa: BLE001
        fallback = settings.GEMINI_FALLBACK_MODEL
        if fallback and _is_transient(exc):
            logger.warning("Chat model %s failed (%s); falling back to %s",
                           settings.chat_model, exc, fallback)
            return await build_llm(fallback, with_tools=with_tools).ainvoke(messages)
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
    try:
        record = await apply_fn(state.project_slug, file_key, version, instruction)
        return (f"Successfully updated the {artifact}.", EditRecord(**record))
    except Exception as e:  # noqa: BLE001 — a failed edit must not break the chat
        logger.exception("Edit tool %s failed", name)
        return (f"The {artifact} edit failed: {e}", None)


async def run_node(state: EditState) -> dict:
    system = load_prompt("edit_chat", "system_prompt")
    context = build_context(state.project_slug, state.target)
    context_turn = load_prompt("edit_chat", "user_prompt").format(context=context)

    messages = [
        SystemMessage(content=system + "\n\n" + context_turn),
        *state.messages[-HISTORY_MAX_MESSAGES:],
    ]

    edits: list[EditRecord] = []
    final = None
    for _ in range(MAX_TOOL_ROUNDS):
        response = await _ainvoke_with_fallback(messages, with_tools=True)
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
        final = await _ainvoke_with_fallback(messages, with_tools=False)

    raw = getattr(final, "content", "")
    if isinstance(raw, list):
        raw = "".join(p.get("text", "") for p in raw if isinstance(p, dict))
    text = (raw or "").strip()
    if not text:
        text = "Done." if edits else "I couldn't produce a response — please try again."

    return {"answer": text, "messages": [AIMessage(content=text)], "edits": edits}
