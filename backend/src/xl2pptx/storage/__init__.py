"""Filesystem storage layer — the filesystem is the database.

`paths` maps the storage layout, `manifests` holds the Pydantic manifest
models (atomic JSON read/write), and `repository` is the ONLY writer of
manifests + source bytes (version creation serialized per file).
"""
