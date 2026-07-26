"""Importing this package registers every ORM table on Base.metadata."""

from xl2pptx.db.models import chat  # noqa: F401  (registers chat_messages)
from xl2pptx.db.models import user  # noqa: F401  (registers users)
