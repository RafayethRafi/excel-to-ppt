"""Custom exceptions and the FastAPI handlers that render them.

Same shape as the Growvana backend: a base `AppException` carrying an HTTP
status + structured details, subclassed per failure mode, rendered to a
consistent JSON envelope `{error, message, details}`.
"""

from typing import Any, Optional

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse


class AppException(Exception):
    """Base exception for all application exceptions."""

    def __init__(
        self,
        message: str,
        status_code: int = status.HTTP_500_INTERNAL_SERVER_ERROR,
        details: Optional[dict[str, Any]] = None,
    ):
        self.message = message
        self.status_code = status_code
        self.details = details or {}
        super().__init__(self.message)


class NotFoundError(AppException):
    def __init__(self, resource: str, identifier: Any):
        super().__init__(
            message=f"{resource} not found: {identifier}",
            status_code=status.HTTP_404_NOT_FOUND,
            details={"resource": resource, "identifier": str(identifier)},
        )


class ValidationError(AppException):
    def __init__(self, message: str, details: Optional[dict[str, Any]] = None):
        super().__init__(message, status.HTTP_422_UNPROCESSABLE_ENTITY, details)


class ElementNotFoundError(AppException):
    """A direct-edit element path no longer resolves against the current deck body."""

    def __init__(self, detail: str = "That element can no longer be found in the current deck."):
        super().__init__(
            f"{detail} Please click the element again.",
            status.HTTP_409_CONFLICT,
            {"code": "element_not_found"},
        )


class AuthenticationError(AppException):
    def __init__(self, message: str = "Authentication failed"):
        super().__init__(message, status.HTTP_401_UNAUTHORIZED)


class AuthorizationError(AppException):
    def __init__(self, message: str = "Permission denied"):
        super().__init__(message, status.HTTP_403_FORBIDDEN)


class InvalidFileTypeError(AppException):
    def __init__(self, message: str = "Unsupported file type. Expected .xlsx, .xls, or .csv"):
        super().__init__(
            message, status.HTTP_400_BAD_REQUEST, {"code": "invalid_file_type"}
        )


class FileTooLargeError(AppException):
    def __init__(self, max_mb: int):
        super().__init__(
            f"File exceeds the {max_mb} MB upload limit",
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            {"code": "file_too_large", "max_mb": max_mb},
        )


class ParseError(AppException):
    """The Excel/CSV file could not be parsed."""

    def __init__(self, message: str):
        super().__init__(message, status.HTTP_422_UNPROCESSABLE_ENTITY, {"code": "parse_error"})


class ConversionError(AppException):
    """The Excel → PPTX conversion pipeline failed."""

    def __init__(self, message: str):
        super().__init__(
            message, status.HTTP_500_INTERNAL_SERVER_ERROR, {"code": "conversion_error"}
        )


class StorageError(AppException):
    """Supabase Storage upload/download failed."""

    def __init__(self, message: str):
        super().__init__(
            message, status.HTTP_502_BAD_GATEWAY, {"code": "storage_error"}
        )


class ExternalServiceError(AppException):
    """External service error (LLM, Supabase, etc.)."""

    def __init__(self, service: str, message: str):
        super().__init__(
            f"{service} error: {message}",
            status.HTTP_502_BAD_GATEWAY,
            {"service": service},
        )


def register_exception_handlers(app: FastAPI) -> None:
    """Register exception handlers with the FastAPI app."""

    @app.exception_handler(AppException)
    async def app_exception_handler(request: Request, exc: AppException):
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": exc.__class__.__name__,
                "message": exc.message,
                "details": exc.details,
            },
        )

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "error": "InternalServerError",
                "message": "An unexpected error occurred",
                "details": {},
            },
        )
