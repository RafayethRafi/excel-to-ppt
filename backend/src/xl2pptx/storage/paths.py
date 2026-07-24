"""Storage layout + slug helpers.

Layout (everything under STORAGE_DIR):

    {slug}/project.json
    {slug}/files/{file_key}/file.json
    {slug}/files/{file_key}/versions/v{n}/source.{ext}
    {slug}/files/{file_key}/versions/v{n}/{snapshot,analysis,changes}.json
    {slug}/files/{file_key}/versions/v{n}/deck.{html,pptx}

`file_key = slugify(filename stem)` — this is how "match by name" works:
underscores normalize to hyphens so `Q3 Sales.xlsx` / `q3_sales.xlsx` are the
same logical file.
"""

import re
import unicodedata
from pathlib import Path

from xl2pptx.core.config import settings


def storage_root() -> Path:
    """Root under which every project folder lives."""
    return settings.storage_root


def slugify(text: str) -> str:
    """Lowercased ascii slug: accents stripped, `_` and runs of non-alphanumerics
    collapse to single hyphens. Never empty — falls back to 'untitled'."""
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    text = text.lower().replace("_", "-")
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text or "untitled"


def file_key_for(filename: str) -> str:
    """Slug of the filename stem — versions of the same logical file share it."""
    return slugify(Path(filename).stem)


# Project ---------------------------------------------------------------------

def project_dir(project_slug: str) -> Path:
    return storage_root() / project_slug


def project_manifest_path(project_slug: str) -> Path:
    return project_dir(project_slug) / "project.json"


# File ------------------------------------------------------------------------

def file_dir(project_slug: str, file_key: str) -> Path:
    return project_dir(project_slug) / "files" / file_key


def file_manifest_path(project_slug: str, file_key: str) -> Path:
    return file_dir(project_slug, file_key) / "file.json"


# Version ---------------------------------------------------------------------

def version_dir(project_slug: str, file_key: str, version: int) -> Path:
    return file_dir(project_slug, file_key) / "versions" / f"v{version}"


def source_path(project_slug: str, file_key: str, version: int, filename: str) -> Path:
    """The uploaded bytes, stored as source.{ext} (ext from the original name)."""
    ext = Path(filename).suffix.lstrip(".").lower() or "bin"
    return version_dir(project_slug, file_key, version) / f"source.{ext}"


def artifact_path(project_slug: str, file_key: str, version: int, name: str) -> Path:
    """A pipeline artifact (snapshot.json, analysis.json, changes.json, deck.html,
    deck.pptx, report.html, report.pdf)."""
    return version_dir(project_slug, file_key, version) / name


def slides_dir(project_slug: str, file_key: str, version: int) -> Path:
    """Directory holding per-slide PNGs (slide-01.png, …) — the stable deck viewer."""
    return version_dir(project_slug, file_key, version) / "slides"


def slide_path(project_slug: str, file_key: str, version: int, index: int) -> Path:
    """One rendered slide image (1-based index), zero-padded: slides/slide-01.png."""
    return slides_dir(project_slug, file_key, version) / f"slide-{index:02d}.png"


def edited_dir(project_slug: str, file_key: str, version: int) -> Path:
    """Chat working copies of the app-created files (deck/report). Preferred by the
    viewer when present; the originals are never mutated. Uploaded xlsx is never here."""
    return version_dir(project_slug, file_key, version) / "edited"
