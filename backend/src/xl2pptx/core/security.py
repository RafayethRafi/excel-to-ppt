"""Auth helpers — basic-auth gate for the interactive API docs.

Filesystem-first, single-user local app: there is no user auth. Only the
Swagger/ReDoc/Scalar docs are optionally gated behind HTTP Basic.
"""

import secrets

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBasic, HTTPBasicCredentials

from xl2pptx.core.config import settings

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
