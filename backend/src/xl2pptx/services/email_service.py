"""Transactional email via Brevo's HTTP API (not SMTP).

SMTP ports (587/465/25) are commonly blocked outbound in sandboxed/
containerized environments even when HTTPS isn't — so this rides Brevo's
REST API (https://api.brevo.com/v3/smtp/email) over HTTPS instead of raw
SMTP. Optional integration, same "degrade gracefully" convention as DB_SAVE/
ENABLE_AI: if it isn't configured, `send_email` logs and returns instead of
raising — signup/invite must succeed even if mail can't go out. Sends are
scheduled on FastAPI's `BackgroundTasks` by the caller so they never add
network latency to the HTTP response.
"""

import httpx

from xl2pptx.core.config import settings
from xl2pptx.core.logging_config import get_logger

logger = get_logger(__name__)

BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email"


async def send_email(to: str, subject: str, html_body: str) -> None:
    if not settings.email_enabled:
        logger.info(f"Email disabled (Brevo not configured) — skipping '{subject}' to {to}")
        return

    payload = {
        "sender": {"name": settings.EMAIL_FROM_NAME, "email": settings.EMAIL_FROM_ADDRESS},
        "to": [{"email": to}],
        "subject": subject,
        "htmlContent": html_body,
    }
    headers = {
        "accept": "application/json",
        "content-type": "application/json",
        "api-key": settings.BREVO_API_KEY,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(BREVO_SEND_URL, json=payload, headers=headers)
        if resp.status_code >= 400:
            logger.error(f"Failed to send '{subject}' to {to}: {resp.status_code} {resp.text}")
        else:
            logger.info(f"Sent '{subject}' to {to}")
    except Exception as e:  # noqa: BLE001 — email must never break the caller's flow
        logger.error(f"Failed to send '{subject}' to {to}: {e}")


# Templates ---------------------------------------------------------------------
# Plain f-string HTML — no templating layer, this app doesn't need one yet.

def welcome_email_html(username: str) -> str:
    return f"""
    <p>Hi {username},</p>
    <p>Welcome to xl2pptx! Your account is ready — upload a spreadsheet to turn
    it into a themed, AI-designed slide deck.</p>
    """


def collaborator_invite_html(project_name: str, inviter_username: str, role: str) -> str:
    access = "read &amp; write" if role == "write" else "read only"
    return f"""
    <p>Hi,</p>
    <p><strong>{inviter_username}</strong> invited you to collaborate on the
    xl2pptx project <strong>{project_name}</strong>, with {access} access.</p>
    <p>Log in to xl2pptx to view it.</p>
    """


def password_reset_html(reset_link: str) -> str:
    return f"""
    <p>Someone requested a password reset for your xl2pptx account.</p>
    <p><a href="{reset_link}">Click here to set a new password</a>. This link
    expires in {settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES} minutes.</p>
    <p>If you didn't request this, you can ignore this email.</p>
    """
