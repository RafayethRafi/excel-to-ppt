"""API v1 router — aggregates all v1 endpoint routers."""

from fastapi import APIRouter

from xl2pptx.api.v1.endpoints import auth, chat, files, health, projects

api_router = APIRouter()

api_router.include_router(health.router, prefix="/health", tags=["health"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(projects.router, prefix="/projects", tags=["projects"])
# File + version routes live under /projects/{slug}/files/...
api_router.include_router(files.router, prefix="/projects", tags=["files"])
# Project edit-chat lives under /projects/{slug}/chat/...
api_router.include_router(chat.router, prefix="/projects", tags=["chat"])
