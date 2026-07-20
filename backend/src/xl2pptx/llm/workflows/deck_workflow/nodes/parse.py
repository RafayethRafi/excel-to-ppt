"""Parse node — source file → ParsedWorkbook + snapshot.json + chart datasets.

No LLM here: the snapshot stats and chart data are computed by code so the
numbers on slides are never hallucinated.
"""

from xl2pptx.llm.workflows.deck_workflow.state import PipelineState
from xl2pptx.services import csv_parser_service, dataprep_service, excel_parser_service
from xl2pptx.storage import paths, repository
from xl2pptx.storage.manifests import write_data


def parse_workbook(file_type: str, data: bytes):
    """Shared parse dispatch (also used by the changes node for the prior version)."""
    if file_type == "csv":
        return csv_parser_service.parse(data)
    return excel_parser_service.parse(data)


async def parse_node(state: PipelineState) -> None:
    src = paths.source_path(state.project_slug, state.file_key, state.version, state.file_name)
    state.workbook = parse_workbook(state.file_type, src.read_bytes())
    state.snapshot = dataprep_service.build_snapshot(state.workbook)
    write_data(
        paths.artifact_path(state.project_slug, state.file_key, state.version, "snapshot.json"),
        state.snapshot,
    )
    repository.mark_artifact(state.project_slug, state.file_key, state.version, artifact="snapshot")
    # Chart datasets are deterministic — build them here (owned by code).
    state.chart_data = dataprep_service.build_chart_datasets(state.workbook)
