"""Thin async wrapper over the official ``google-genai`` SDK (Google Gemini).

This module is the single LLM entry point for xl2pptx. It exposes two async
helpers — :func:`generate_text` (HTML deck generation + narratives) and
:func:`generate_structured` (validated Pydantic output for insights / slide
plans) — over the Google Gemini Developer API. There is no Anthropic SDK here.

Verified SDK behaviors
----------------------
Verified against **google-genai (python-genai) v1.33.0** using the Context7
docs for ``/googleapis/python-genai`` (2026-07):

* Client is built with ``genai.Client(api_key=...)`` and the async surface is
  ``await client.aio.models.generate_content(model=..., contents=...,
  config=types.GenerateContentConfig(...))``. ``contents`` accepts a plain
  string (the user prompt).
* ``system_instruction`` is a field of ``types.GenerateContentConfig`` — the
  system prompt is passed there, NOT inside ``contents``.
* ``temperature`` is a field of ``types.GenerateContentConfig``.
* Structured output: set ``response_mime_type="application/json"`` and
  ``response_schema=<pydantic BaseModel subclass>`` on the config. The SDK then
  populates ``response.parsed`` with the validated model instance.
* ``response.parsed`` is a real Pydantic *Field* on ``GenerateContentResponse``
  (``Optional[Union[pydantic.BaseModel, dict, Enum]]``, default ``None``),
  populated at construction time — "First candidate from the parsed response if
  response_schema is provided. Not available for streaming." We use the
  non-streaming call, so ``.parsed`` is available; we still fall back to
  ``schema.model_validate_json(response.text)`` defensively.

Model id
--------
The default model id lives in ``settings.GEMINI_MODEL`` (``"gemini-3.1-pro"``)
and stays fully env-configurable (``GEMINI_MODEL`` / ``.env``). Note: the exact
public id string for "Gemini 3.1 Pro" was NOT confirmable against the SDK/docs
at authoring time — the nearest confirmed Gemini-3 ids are ``gemini-3-pro`` /
``gemini-3-pro-preview``. Override ``GEMINI_MODEL`` if the deployed id differs.

Note on thinking config: Gemini-3 models expose ``types.ThinkingConfig`` with a
``thinking_level`` ("high"/"low") knob (thinking is on by default for Pro). It
is intentionally NOT set here — defaults are used to keep this wrapper minimal
and provider-agnostic; add it deliberately at call sites if needed.
"""

from __future__ import annotations

import asyncio
from functools import lru_cache

from google import genai
from google.genai import types
from pydantic import BaseModel

from xl2pptx.core.config import settings
from xl2pptx.core.exceptions import ExternalServiceError
from xl2pptx.core.logging_config import get_logger

logger = get_logger(__name__)


@lru_cache
def _get_client() -> genai.Client:
    """Build and cache the google-genai client (one per process).

    Uses ``settings.google_api_key`` which prefers ``GEMINI_API_KEY`` and falls
    back to ``GOOGLE_API_KEY``.
    """
    api_key = settings.google_api_key
    if not api_key:
        raise ExternalServiceError(
            "Gemini",
            "no API key configured (set GEMINI_API_KEY or GOOGLE_API_KEY)",
        )
    return genai.Client(api_key=api_key)


def _resolve_model(model: str | None) -> str:
    """Explicit ``model`` arg wins, else the configured default."""
    return model or settings.GEMINI_MODEL


_MAX_ATTEMPTS = 4
_BACKOFF_SECONDS = 2.0  # 2s, 4s, 8s between attempts


def _is_retryable(exc: Exception) -> bool:
    """Transient Gemini failures: rate limits, overload, server hiccups."""
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if code in (429, 500, 503):
        return True
    text = str(exc)
    return any(t in text for t in ("UNAVAILABLE", "RESOURCE_EXHAUSTED", "503", "429"))


async def _generate_with_retry(client: genai.Client, **kwargs):
    """``generate_content`` with exponential backoff on transient errors."""
    for attempt in range(1, _MAX_ATTEMPTS + 1):
        try:
            return await client.aio.models.generate_content(**kwargs)
        except Exception as exc:  # noqa: BLE001 — classify, then re-raise or retry
            if attempt == _MAX_ATTEMPTS or not _is_retryable(exc):
                raise
            delay = _BACKOFF_SECONDS * 2 ** (attempt - 1)
            logger.warning(
                "Gemini transient error (attempt %d/%d), retrying in %.0fs: %s",
                attempt, _MAX_ATTEMPTS, delay, exc,
            )
            await asyncio.sleep(delay)


async def _generate(client: genai.Client, model_id: str, **kwargs):
    """Retry the primary model; if it is still unavailable, fall back once.

    ``GEMINI_MODEL`` stays the primary. Only transient exhaustion (still
    503/429 after all retries) triggers ``GEMINI_FALLBACK_MODEL``; hard errors
    (bad request, 404 model id, auth) raise immediately.
    """
    fallback = settings.GEMINI_FALLBACK_MODEL
    candidates = [model_id] + ([fallback] if fallback and fallback != model_id else [])
    for i, candidate in enumerate(candidates):
        try:
            return await _generate_with_retry(client, model=candidate, **kwargs)
        except Exception as exc:  # noqa: BLE001 — fall back only on transient exhaustion
            if not _is_retryable(exc) or i == len(candidates) - 1:
                raise
            logger.warning(
                "Model %s still unavailable after retries, falling back to %s",
                candidate, candidates[i + 1],
            )


async def generate_text(
    system: str,
    user: str,
    *,
    temperature: float = 0.7,
    model: str | None = None,
) -> str:
    """Return the model's text output (HTML deck generation + narratives)."""
    client = _get_client()
    model_id = _resolve_model(model)
    try:
        response = await _generate(
            client,
            model_id,
            contents=user,
            config=types.GenerateContentConfig(
                system_instruction=system or None,
                temperature=temperature,
            ),
        )
    except Exception as exc:  # noqa: BLE001 — normalize any SDK/transport error
        logger.error("Gemini generate_text failed (model=%s): %s", model_id, exc)
        raise ExternalServiceError("Gemini", str(exc)) from exc

    text = getattr(response, "text", None)
    if not text:
        raise ExternalServiceError("Gemini", "empty text response")
    return text


async def generate_structured(
    system: str,
    user: str,
    schema: type[BaseModel],
    *,
    temperature: float = 0.3,
    model: str | None = None,
) -> BaseModel:
    """Return a validated ``schema`` instance via Gemini structured output.

    Sets ``response_mime_type="application/json"`` + ``response_schema=schema``
    on the config, then returns ``response.parsed`` (already a ``schema``
    instance) when available, falling back to validating ``response.text``.
    """
    client = _get_client()
    model_id = _resolve_model(model)
    try:
        response = await _generate(
            client,
            model_id,
            contents=user,
            config=types.GenerateContentConfig(
                system_instruction=system or None,
                temperature=temperature,
                response_mime_type="application/json",
                response_schema=schema,
            ),
        )
    except Exception as exc:  # noqa: BLE001 — normalize any SDK/transport error
        logger.error("Gemini generate_structured failed (model=%s): %s", model_id, exc)
        raise ExternalServiceError("Gemini", str(exc)) from exc

    # Preferred path: the SDK-parsed object.
    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, schema):
        return parsed
    if isinstance(parsed, dict):
        try:
            return schema.model_validate(parsed)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Gemini .parsed dict failed validation, falling back to text: %s", exc)

    # Fallback: validate the raw JSON text.
    raw = getattr(response, "text", None)
    if not raw:
        raise ExternalServiceError("Gemini", "empty structured response")
    try:
        return schema.model_validate_json(raw)
    except Exception as exc:  # noqa: BLE001
        raise ExternalServiceError(
            "Gemini", f"could not parse structured output into {schema.__name__}: {exc}"
        ) from exc
