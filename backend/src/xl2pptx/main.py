"""Main application entry point (filesystem-first for projects/decks; Postgres
required for user accounts + the chat feature)."""

import os
import time
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.openapi.docs import get_redoc_html, get_swagger_ui_html
from fastapi.security import HTTPBasicCredentials

from xl2pptx.api.v1.router import api_router
from xl2pptx.core.config import settings
from xl2pptx.core.exceptions import register_exception_handlers
from xl2pptx.core.logging_config import get_logger, setup_logging
from xl2pptx.core.security import verify_swagger_credentials

logger = get_logger(__name__)


async def _init_core_db() -> None:
    """Create/verify Postgres + the SQLAlchemy tables (users, chat_messages).

    Fatal on failure: logging in requires the `users` table, so an unreachable
    Postgres must stop startup rather than silently degrade.
    """
    from xl2pptx.db.init_db import check_and_create_db, init_models

    await check_and_create_db()
    await init_models()
    logger.info("Postgres ready (users, chat_messages)")


async def _init_chat_checkpointer(app: FastAPI) -> None:
    """Bring up the LangGraph checkpointer pool for the edit-chat (gated by DB_SAVE).

    Non-fatal: on any failure the chat is simply unavailable (db_manager stays
    None) while the rest of the app — including auth — runs normally.
    """
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

    from xl2pptx.db.db_manager import DatabaseManager
    from xl2pptx.llm.utils.checkpoint_serde import xl2pptx_serde

    db_manager = DatabaseManager(settings.DATABASE_URL)
    await db_manager.initialize()
    # Create the checkpointer's own tables once.
    async with db_manager.get_connection() as conn:
        await AsyncPostgresSaver(conn, serde=xl2pptx_serde).setup()
    app.state.db_manager = db_manager
    logger.info("Chat checkpointer ready")


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    settings.storage_root.mkdir(parents=True, exist_ok=True)
    await _init_core_db()
    app.state.db_manager = None
    if settings.DB_SAVE:
        try:
            await _init_chat_checkpointer(app)
        except Exception as e:  # noqa: BLE001 — chat is optional; app still runs
            logger.error(f"Chat checkpointer init failed ({e}); chat disabled")
            app.state.db_manager = None
    logger.info(
        f"Started {settings.PROJECT_NAME} v{settings.VERSION} — storage={settings.storage_root}"
    )
    yield
    if getattr(app.state, "db_manager", None) is not None:
        await app.state.db_manager.cleanup()


def create_application() -> FastAPI:
    app = FastAPI(
        title=settings.PROJECT_NAME,
        description=settings.PROJECT_DESCRIPTION,
        version=settings.VERSION,
        openapi_url=None,  # gated behind basic-auth below
        docs_url=None,
        redoc_url=None,
        lifespan=lifespan,
        debug=settings.DEBUG,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.ALLOWED_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    register_exception_handlers(app)

    @app.middleware("http")
    async def add_process_time_header(request: Request, call_next: Any):
        start = time.time()
        response = await call_next(request)
        response.headers["X-Process-Time"] = str(time.time() - start)
        return response

    app.include_router(api_router, prefix=settings.API_V1_STR)

    @app.get("/")
    async def root():
        return {"status": "healthy", "version": settings.VERSION}

    # ── Basic-auth-gated API docs ──────────────────────────────────────
    @app.get(f"{settings.API_V1_STR}/openapi.json", include_in_schema=False)
    async def custom_openapi(_: HTTPBasicCredentials = Depends(verify_swagger_credentials)):
        return app.openapi()

    @app.get(f"{settings.API_V1_STR}/docs", include_in_schema=False)
    async def custom_swagger_ui(_: HTTPBasicCredentials = Depends(verify_swagger_credentials)):
        return get_swagger_ui_html(
            openapi_url=f"{settings.API_V1_STR}/openapi.json",
            title=f"{settings.PROJECT_NAME} - Docs",
        )

    @app.get(f"{settings.API_V1_STR}/redoc", include_in_schema=False)
    async def custom_redoc(_: HTTPBasicCredentials = Depends(verify_swagger_credentials)):
        return get_redoc_html(
            openapi_url=f"{settings.API_V1_STR}/openapi.json",
            title=f"{settings.PROJECT_NAME} - ReDoc",
        )

    return app


app = create_application()


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("xl2pptx.main:app", host="0.0.0.0", port=port, reload=settings.DEBUG, log_level="info")
