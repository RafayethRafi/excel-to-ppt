"""Postgres layer — used ONLY by the project edit-chat.

The rest of xl2pptx stays filesystem-first (projects/files/versions are folders +
JSON manifests). Postgres holds the per-project chat transcript (`chat_messages`,
via SQLAlchemy) and, separately, the LangGraph checkpointer's working memory (via
a psycopg pool in `db_manager.py`). All DB startup work is gated by
`settings.DB_SAVE`.
"""
