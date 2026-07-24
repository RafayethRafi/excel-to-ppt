"""Edit-chat workflow graph.

M2:  START → agent → END   (answer / discuss the project's files)
M3+: START → agent → (tools → agent)* → END  (agent calls edit tools that
      apply changes to the deck/report working copies and re-render).

Runs per project; the checkpointer restores the project's working memory each
turn (thread id `deck-chat::<project_slug>`).
"""

from langgraph.graph import END, START, StateGraph

from xl2pptx.llm.workflows.edit_workflow.nodes import agent
from xl2pptx.llm.workflows.edit_workflow.state import EditState


def build_graph(checkpointer=None):
    graph = StateGraph(EditState)
    graph.add_node("agent", agent.run_node)
    graph.add_edge(START, "agent")
    graph.add_edge("agent", END)
    compiled = graph.compile(checkpointer=checkpointer)
    compiled.name = "xl2pptx Edit Chat"
    return compiled
