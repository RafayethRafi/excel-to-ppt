"""Custom LangGraph checkpoint serializer.

Built-in Python types are already safe; only our own Pydantic models nested in
workflow state must be registered here, or LangGraph warns (and future versions
refuse) on deserialization. Add any new state model / nested model here.
"""

from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer

XL2PPTX_ALLOWED_MSGPACK_MODULES = [
    ("xl2pptx.llm.workflows.edit_workflow.state", "EditState"),
    ("xl2pptx.llm.workflows.edit_workflow.state", "EditRecord"),
]

xl2pptx_serde = JsonPlusSerializer(
    allowed_msgpack_modules=XL2PPTX_ALLOWED_MSGPACK_MODULES,
)
