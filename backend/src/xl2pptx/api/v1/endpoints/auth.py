"""Signup / login / logout / me — session carried as a JWT in an HttpOnly cookie.

The cookie (not a bearer token) is what lets the browser attach the session
automatically to endpoints it loads directly as resources (deck iframe, slide
images, .pptx/report.pdf downloads) without any JS-side header plumbing.
"""

from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from xl2pptx.api.v1.schemas.auth import (
    ForgotPasswordRequest,
    LoginRequest,
    ResetPasswordRequest,
    SignupRequest,
    UserOut,
)
from xl2pptx.core.config import settings
from xl2pptx.core.deps import get_current_user
from xl2pptx.core.exceptions import AuthenticationError, ValidationError
from xl2pptx.core.security import (
    create_access_token,
    create_password_reset_token,
    decode_password_reset_token,
    hash_password,
    verify_password,
)
from xl2pptx.db.crud.user import crud_user
from xl2pptx.db.models.user import User
from xl2pptx.db.session import get_async_db
from xl2pptx.services import email_service

router = APIRouter()


def _set_session_cookie(response: Response, user: User) -> None:
    token = create_access_token(user.id, user.username, user.token_version)
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        path="/",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


@router.post("/signup", response_model=UserOut, status_code=201)
async def signup(
    payload: SignupRequest,
    response: Response,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_async_db),
):
    username = payload.username.strip()
    email = payload.email.strip().lower()
    if await crud_user.get_by_username(db, username) is not None:
        raise ValidationError("Username already taken", {"username": username})
    if await crud_user.get_by_email(db, email) is not None:
        raise ValidationError("An account with that email already exists", {"email": email})
    user = await crud_user.create(db, username, email, hash_password(payload.password))
    # Commit explicitly rather than relying on get_async_db's post-yield
    # commit: the response (with its session cookie) can otherwise reach the
    # client and trigger an immediate follow-up request before that commit
    # has actually landed, which would 401 (the new user row isn't visible
    # yet to a fresh session on another connection).
    await db.commit()
    _set_session_cookie(response, user)
    background.add_task(
        email_service.send_email,
        email,
        "Welcome to xl2pptx",
        email_service.welcome_email_html(username),
    )
    return UserOut(id=str(user.id), username=user.username)


@router.post("/login", response_model=UserOut)
async def login(
    payload: LoginRequest, response: Response, db: AsyncSession = Depends(get_async_db)
):
    user = await crud_user.get_by_username(db, payload.username.strip())
    if user is None or not user.is_active or not verify_password(
        payload.password, user.hashed_password
    ):
        raise AuthenticationError("Invalid username or password")
    _set_session_cookie(response, user)
    return UserOut(id=str(user.id), username=user.username)


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(key=settings.COOKIE_NAME, path="/")
    return {"logged_out": True}


@router.get("/me", response_model=UserOut)
async def get_me(current_user: User = Depends(get_current_user)):
    return UserOut(id=str(current_user.id), username=current_user.username)


_GENERIC_RESET_MESSAGE = {"message": "If that email has an account, a reset link was sent."}


@router.post("/forgot-password")
async def forgot_password(
    payload: ForgotPasswordRequest,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_async_db),
):
    """Always returns the same generic message, whether or not the email
    exists, so this endpoint can't be used to enumerate accounts."""
    user = await crud_user.get_by_email(db, payload.email.strip().lower())
    if user is not None and user.is_active:
        token = create_password_reset_token(user.id, user.token_version)
        link = f"{settings.FRONTEND_URL}/reset-password?token={token}"
        background.add_task(
            email_service.send_email,
            user.email,
            "Reset your xl2pptx password",
            email_service.password_reset_html(link),
        )
    return _GENERIC_RESET_MESSAGE


@router.post("/reset-password")
async def reset_password(
    payload: ResetPasswordRequest, db: AsyncSession = Depends(get_async_db)
):
    token_payload = decode_password_reset_token(payload.token)
    try:
        user_id = UUID(token_payload["sub"])
    except (KeyError, ValueError) as exc:
        raise AuthenticationError("Invalid or expired reset link") from exc
    user = await crud_user.get_by_id(db, user_id)
    if (
        user is None
        or not user.is_active
        or token_payload.get("token_version") != user.token_version
    ):
        raise AuthenticationError("Invalid or expired reset link")
    user.hashed_password = hash_password(payload.new_password)
    user.token_version += 1  # invalidates this token + any other active sessions
    await db.commit()  # see the signup endpoint for why this can't wait for get_async_db's commit
    return {"reset": True}
