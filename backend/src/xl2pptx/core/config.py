"""Application configuration using Pydantic BaseSettings.

Filesystem-first: no database, no object storage. Projects and file versions
live under STORAGE_DIR as folders + JSON manifests. AI is Google Gemini.
"""

import getpass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    # Application
    PROJECT_NAME: str = "xl2pptx"
    PROJECT_DESCRIPTION: str = (
        "Excel/CSV → AI-designed PowerPoint decks with version change tracking"
    )
    VERSION: str = "0.1.0"
    DEBUG: bool = False
    ENVIRONMENT: str = "development"  # development | staging | production

    # API
    API_V1_STR: str = "/api/v1"
    ALLOWED_ORIGINS: list[str] = ["*"]

    # Storage (the filesystem is the database) --------------------------------
    # Root under which every project folder lives. Relative paths resolve
    # against the backend working directory.
    STORAGE_DIR: Path = Path("data/projects")

    # AI (Google Gemini) ------------------------------------------------------
    # Reads GEMINI_API_KEY (or GOOGLE_API_KEY) from the environment.
    GEMINI_API_KEY: str = ""
    GOOGLE_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash"  # override in .env if the exact id differs
    # Used when GEMINI_MODEL is still unavailable (503/429) after retries;
    # set to "" to disable falling back.
    GEMINI_FALLBACK_MODEL: str = "gemini-3-flash-preview"
    # Model for the project edit-chat (langchain-google-genai). Falls back to
    # GEMINI_MODEL when left empty.
    GEMINI_CHAT_MODEL: str = ""
    ENABLE_AI: bool = True

    # Postgres — chat transcript (SQLAlchemy) + LangGraph checkpointer (psycopg).
    # The rest of the app stays filesystem-first; the DB is ONLY for the chat.
    # DB_SAVE gates all DB startup work — leave false to run without chat.
    DB_SAVE: bool = False
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_USER: str = ""        # empty → the OS user (local peer/trust auth)
    POSTGRES_PASSWORD: str = ""
    POSTGRES_DB: str = "xl2pptx"
    POSTGRES_SSLMODE: str = "prefer"

    # Rendering (HTML deck → images → pptx) -----------------------------------
    # Slide canvas size (px). 1280x720 = 16:9; screenshots taken at 2x for crispness.
    SLIDE_WIDTH: int = 1280
    SLIDE_HEIGHT: int = 720
    RENDER_SCALE: int = 2
    RENDER_TIMEOUT_MS: int = 30_000  # max wait for charts to finish rendering

    # Upload / parse limits ---------------------------------------------------
    MAX_UPLOAD_MB: int = 25
    MAX_ROWS_PER_SHEET: int = 100_000
    MAX_SLIDES_PER_DECK: int = 50

    # Logging
    LOG_LEVEL: str = "INFO"
    LOG_FORMAT: str = "%(asctime)s - %(name)s - %(levelname)s - %(message)s"

    # API docs basic-auth (optional)
    SWAGGER_USER: str = ""
    SWAGGER_PASS: str = ""

    @property
    def google_api_key(self) -> str:
        """Prefer GEMINI_API_KEY, fall back to GOOGLE_API_KEY."""
        return self.GEMINI_API_KEY or self.GOOGLE_API_KEY

    @property
    def storage_root(self) -> Path:
        return self.STORAGE_DIR.expanduser().resolve()

    @property
    def chat_model(self) -> str:
        """Model id for the edit-chat; falls back to the pipeline model."""
        return self.GEMINI_CHAT_MODEL or self.GEMINI_MODEL

    @property
    def postgres_user(self) -> str:
        """Configured user, or the OS user for local peer/trust auth."""
        return self.POSTGRES_USER or getpass.getuser()

    def _pg_netloc(self) -> str:
        auth = self.postgres_user
        if self.POSTGRES_PASSWORD:
            auth = f"{auth}:{self.POSTGRES_PASSWORD}"
        return f"{auth}@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"

    @property
    def ASYNC_DATABASE_URL(self) -> str:
        """asyncpg URL for the SQLAlchemy async engine (CRUD path)."""
        return f"postgresql+asyncpg://{self._pg_netloc()}"

    @property
    def DATABASE_URL(self) -> str:
        """psycopg URL for the LangGraph checkpointer pool."""
        return f"postgresql://{self._pg_netloc()}?sslmode={self.POSTGRES_SSLMODE}"

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        case_sensitive = True
        extra = "ignore"


@lru_cache
def get_settings() -> Settings:
    """Get cached settings instance."""
    load_dotenv(override=True)
    return Settings()


settings = get_settings()
