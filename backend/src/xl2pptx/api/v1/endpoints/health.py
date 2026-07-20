"""Health + readiness endpoints."""

import time

from fastapi import APIRouter

from xl2pptx.core.config import settings
from xl2pptx.storage.paths import storage_root

router = APIRouter()


@router.get("")
async def health():
    return {"status": "healthy", "version": settings.VERSION, "timestamp": time.time()}


@router.get("/ready")
async def ready():
    """Readiness probe — verifies the storage root exists and is writable."""
    root = storage_root()
    writable = False
    try:
        root.mkdir(parents=True, exist_ok=True)
        probe = root / ".probe"
        probe.write_text("ok")
        probe.unlink()
        writable = True
    except Exception:
        writable = False
    return {"status": "ready" if writable else "degraded", "storage": str(root), "writable": writable}
