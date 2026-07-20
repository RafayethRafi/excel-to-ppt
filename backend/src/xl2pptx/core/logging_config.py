"""Logging configuration for the application."""

import logging
import logging.config
import sys
from typing import Any

from xl2pptx.core.config import settings


def setup_logging() -> None:
    """Configure console logging handlers."""
    log_level = getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO)

    logging_config: dict[str, Any] = {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": {
            "default": {
                "format": settings.LOG_FORMAT,
                "datefmt": "%Y-%m-%d %H:%M:%S",
            },
        },
        "handlers": {
            "console": {
                "level": log_level,
                "class": "logging.StreamHandler",
                "formatter": "default",
                "stream": sys.stdout,
            },
        },
        "loggers": {
            "xl2pptx": {"handlers": ["console"], "level": log_level, "propagate": False},
            "uvicorn": {"handlers": ["console"], "level": log_level, "propagate": False},
            "sqlalchemy": {"handlers": ["console"], "level": logging.WARNING, "propagate": False},
            "httpx": {"handlers": ["console"], "level": logging.WARNING, "propagate": False},
        },
        "root": {"handlers": ["console"], "level": log_level},
    }

    logging.config.dictConfig(logging_config)

    if settings.DEBUG:
        logging.getLogger("sqlalchemy.engine").setLevel(logging.INFO)

    logging.getLogger("xl2pptx").info(
        f"Logging configured: level={settings.LOG_LEVEL}, env={settings.ENVIRONMENT}"
    )


def get_logger(name: str) -> logging.Logger:
    """Get a named logger."""
    return logging.getLogger(name)
