"""Health check endpoint reporting server status, AI configuration, and uptime."""

from __future__ import annotations

import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.database import get_db
from app.services.audio_converter import resolve_ffmpeg_binary
from app.services.runtime_config import get_effective_config
from app.services.text_to_speech import get_elevenlabs_pool_status

router = APIRouter(prefix="/api", tags=["health"])

_APP_STARTED_AT = time.monotonic()


def get_uptime_seconds() -> int:
    """Return process uptime in whole seconds."""
    return int(max(0, time.monotonic() - _APP_STARTED_AT))


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict:
    """Return server health, AI readiness, FFmpeg readiness, and uptime."""
    settings = get_settings()
    database_ok = False
    try:
        db.execute(text("SELECT 1"))
        database_ok = True
    except Exception:
        database_ok = False

    runtime_cfg = get_effective_config(db) if database_ok else None
    ffmpeg_available = resolve_ffmpeg_binary() is not None

    overall_status = "ok" if (database_ok and ffmpeg_available) else "degraded"

    return {
        "status": overall_status,
        "service": settings.app_name,
        "environment": settings.environment,
        "uptime_seconds": get_uptime_seconds(),
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "ai_configured": settings.ai_configured,
        "ai_provider": runtime_cfg.provider if runtime_cfg else settings.resolved_provider,
        "google_search_enabled": settings.search_configured,
        "device_auth_configured": settings.device_auth_configured,
        "ffmpeg_available": ffmpeg_available,
        "database_ok": database_ok,
        "elevenlabs_pool": get_elevenlabs_pool_status(),
        "models": {
            "stt": runtime_cfg.stt_model if runtime_cfg else settings.openai_stt_model,
            "chat": runtime_cfg.chat_model if runtime_cfg else settings.openai_chat_model,
            "tts": runtime_cfg.tts_model if runtime_cfg else settings.openai_tts_model,
            "voice": runtime_cfg.tts_voice if runtime_cfg else settings.openai_tts_voice,
        },
    }
