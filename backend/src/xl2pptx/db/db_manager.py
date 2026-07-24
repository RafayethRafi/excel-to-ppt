"""psycopg AsyncConnectionPool — the LangGraph checkpointer path.

Separate from the SQLAlchemy engine (session.py): LangGraph's
`AsyncPostgresSaver` wants a raw psycopg connection with autocommit +
`prepare_threshold=0`. Mirrors blackbox365's db_manager.
"""

import asyncio
from contextlib import asynccontextmanager

from fastapi import HTTPException
from psycopg_pool import AsyncConnectionPool

from xl2pptx.core.logging_config import get_logger

logger = get_logger(__name__)


class DatabaseManager:
    """Async connection pool for the LangGraph Postgres checkpointer."""

    def __init__(self, database_url: str):
        self.pool = AsyncConnectionPool(
            database_url,
            min_size=1,
            max_size=10,
            timeout=30.0,
            open=False,
            kwargs={"autocommit": True, "prepare_threshold": 0},
        )
        self._initialized = False

    async def initialize(self) -> None:
        if not self._initialized:
            await self.pool.open()
            async with self.pool.connection() as conn:
                await conn.execute("SELECT 1")
            self._initialized = True
            logger.info(f"Checkpointer pool initialized: {self.pool.get_stats()}")

    async def cleanup(self) -> None:
        if self._initialized:
            await self.pool.close()
            self._initialized = False
            logger.info("Checkpointer pool closed")

    @asynccontextmanager
    async def get_connection(self):
        """A pooled connection with retry on acquisition failure.

        Caller-code exceptions are stashed and re-raised after the pool context
        closes cleanly; only acquisition/health-check failures retry.
        """
        max_retries = 3
        retry_delay = 1.0
        last_exception = None

        for attempt in range(max_retries):
            try:
                async with self.pool.connection() as conn:
                    await conn.execute("SELECT NOW()")
                    try:
                        yield conn
                        return
                    except HTTPException:
                        raise
                    except Exception as e:
                        last_exception = e
                        logger.warning(f"Error during connection use: {e}")
                        break
            except HTTPException:
                raise
            except Exception as e:
                last_exception = e
                if attempt == max_retries - 1:
                    logger.error(f"Failed to get connection after {max_retries} attempts: {e}")
                    raise
                logger.warning(f"Connection attempt {attempt + 1} failed, retrying...")
                await asyncio.sleep(retry_delay * (2**attempt))

        if last_exception:
            raise last_exception
