"""Unit tests for the filesystem storage layer (no network, no LLM)."""

from xl2pptx.storage.manifests import (
    FileManifest,
    VersionEntry,
    read_file_manifest,
    write_json,
)
from xl2pptx.storage.paths import file_key_for, slugify


def test_slugify_basics():
    assert slugify("Q3 Sales Report") == "q3-sales-report"
    assert slugify("  Ünïcode & symbols!! ") == "unicode-symbols"
    assert slugify("") == "untitled"


def test_file_key_matches_across_names_and_extensions():
    # Same logical file re-uploaded under different casing/format → same key.
    assert file_key_for("Q3 Sales.xlsx") == "q3-sales"
    assert file_key_for("q3_sales.XLSX") == "q3-sales"
    assert file_key_for("Q3-Sales.csv") == "q3-sales"


def test_manifest_roundtrip(tmp_path):
    m = FileManifest(file_key="q3-sales", display_name="Q3 Sales", file_type="xlsx")
    m.versions.append(
        VersionEntry(
            version=1,
            original_filename="Q3 Sales.xlsx",
            file_type="xlsx",
            checksum="abc123",
            size_bytes=1024,
        )
    )
    m.latest_version = 1

    path = tmp_path / "file.json"
    write_json(path, m)
    loaded = read_file_manifest(path)

    assert loaded is not None
    assert loaded.file_key == "q3-sales"
    assert loaded.latest_version == 1
    assert loaded.version(1).original_filename == "Q3 Sales.xlsx"
    assert loaded.version(2) is None
