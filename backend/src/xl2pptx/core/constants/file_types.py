"""Supported source file types and their MIME mappings."""

# Extension -> canonical file_type enum value (matches the `file_type` DB enum).
SUPPORTED_EXTENSIONS: dict[str, str] = {
    "xlsx": "xlsx",
    "xls": "xls",
    "csv": "csv",
}

# Extension -> MIME type (for content-type validation on upload).
MIME_TYPES: dict[str, str] = {
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xls": "application/vnd.ms-excel",
    "csv": "text/csv",
}

PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation"


def ext_of(filename: str) -> str:
    """Lowercased extension without the dot, e.g. 'Report.XLSX' -> 'xlsx'."""
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def is_supported(filename: str) -> bool:
    return ext_of(filename) in SUPPORTED_EXTENSIONS
