"""DB bootstrap — auto-create the database + tables at startup. NO Alembic.

Mirrors blackbox365: `create_all` only creates MISSING tables; columns added to a
model after its table exists are applied via idempotent `additive_columns`.
Called unconditionally from main.py's lifespan (accounts require Postgres
regardless of `settings.DB_SAVE`, which gates only the chat checkpointer) — an
unreachable Postgres surfaces here as a startup-halting exception.
"""

import asyncpg
from sqlalchemy import text

from xl2pptx.core.config import settings
from xl2pptx.core.logging_config import get_logger
from xl2pptx.db.base import Base
from xl2pptx.db.session import async_engine

logger = get_logger(__name__)


async def check_and_create_db() -> None:
    """Create the target database if it doesn't exist (best-effort)."""
    target_db = settings.POSTGRES_DB
    try:
        conn = await asyncpg.connect(
            database="postgres",
            user=settings.postgres_user,
            password=settings.POSTGRES_PASSWORD or None,
            host=settings.POSTGRES_HOST,
            port=settings.POSTGRES_PORT,
            statement_cache_size=0,
        )
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Skipping DB existence check ({e}); assuming '{target_db}' exists")
        return
    try:
        exists = await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", target_db)
        if not exists:
            await conn.execute(f'CREATE DATABASE "{target_db}"')
            logger.info(f"Created database '{target_db}'")
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Could not create database '{target_db}' ({e}); assuming it exists")
    finally:
        await conn.close()


async def init_models() -> None:
    """Create all ORM tables. Auto-create only — no migrations."""
    from xl2pptx.db import models  # noqa: F401  (registers all ORM tables)

    async with async_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # Idempotent additive column migrations for tables that already exist.
    additive_columns: list[str] = [
        # e.g. "ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS edits jsonb NOT NULL DEFAULT '[]'::jsonb",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0",
        # Partial index: enforces uniqueness among real addresses while tolerating
        # NULL email on accounts created before this column existed.
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email_unique ON users (email) WHERE email IS NOT NULL",
    ]
    for stmt in additive_columns:
        try:
            async with async_engine.begin() as conn:
                await conn.execute(text(stmt))
        except Exception as e:  # noqa: BLE001
            logger.warning(f"Additive column migration failed ({stmt}): {e}")
