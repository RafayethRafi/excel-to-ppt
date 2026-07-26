"""Auth helpers: user password hashing + JWT session tokens, plus the
basic-auth gate for the interactive API docs.
"""

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBasic, HTTPBasicCredentials

from xl2pptx.core.config import settings
from xl2pptx.core.exceptions import AuthenticationError

basic_security = HTTPBasic()


def verify_swagger_credentials(
    credentials: HTTPBasicCredentials = Depends(basic_security),
) -> None:
    correct_user = secrets.compare_digest(credentials.username, settings.SWAGGER_USER)
    correct_pass = secrets.compare_digest(credentials.password, settings.SWAGGER_PASS)
    if not (correct_user and correct_pass):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
            headers={"WWW-Authenticate": "Basic"},
        )


# User accounts ---------------------------------------------------------------

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), hashed_password.encode("utf-8"))


def create_access_token(user_id: UUID, username: str, token_version: int) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "username": username,
        "token_version": token_version,
        "iat": now,
        "exp": now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except jwt.PyJWTError as exc:
        raise AuthenticationError("Invalid or expired session") from exc


# Password reset ---------------------------------------------------------------
# Separate token pair from the session JWT above: a distinct `purpose` claim
# means a reset token can't be replayed as a session cookie (or vice versa),
# and it embeds the token_version at issuance so redeeming it (which bumps
# token_version) makes the same link unusable a second time.

def create_password_reset_token(user_id: UUID, token_version: int) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "token_version": token_version,
        "purpose": "password_reset",
        "iat": now,
        "exp": now + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def decode_password_reset_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except jwt.PyJWTError as exc:
        raise AuthenticationError("Invalid or expired reset link") from exc
    if payload.get("purpose") != "password_reset":
        raise AuthenticationError("Invalid or expired reset link")
    return payload
