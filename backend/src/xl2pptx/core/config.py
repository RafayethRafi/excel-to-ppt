"""Application configuration using Pydantic BaseSettings.

Filesystem-first: no database, no object storage. Projects and file versions
live under STORAGE_DIR as folders + JSON manifests. AI is Google Gemini.
"""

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
    ENABLE_AI: bool = True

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
