"""Runtime AI and robot security settings endpoints (never exposing secrets)."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import (
    SUPPORTED_CHAT_MODELS,
    SUPPORTED_STT_MODELS,
    SUPPORTED_TTS_MODELS,
    SUPPORTED_TTS_VOICES,
    get_settings,
)
from app.database.database import get_db
from app.database.models import AppSetting
from app.security.authentication import hash_token, mask_token, require_dashboard_auth
from app.services.runtime_config import get_effective_config
from app.services.text_to_speech import get_elevenlabs_pool_status, reset_elevenlabs_key_pool

router = APIRouter(prefix="/api", tags=["settings"])


class SettingsUpdateRequest(BaseModel):
    """Non-secret configuration and optional device token rotation payload."""

    stt_model: Optional[str] = Field(default=None, min_length=2, max_length=64)
    chat_model: Optional[str] = Field(default=None, min_length=2, max_length=64)
    tts_model: Optional[str] = Field(default=None, min_length=2, max_length=64)
    tts_voice: Optional[str] = Field(default=None, min_length=2, max_length=64)
    tts_instructions: Optional[str] = Field(default=None, max_length=500)
    max_answer_words: Optional[int] = Field(default=None, ge=15, le=500)
    memory_window: Optional[int] = Field(default=None, ge=0, le=50)
    new_device_auth_token: Optional[str] = Field(default=None, min_length=12, max_length=256)


def _upsert_setting(db: Session, key: str, value: str) -> None:
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value=value))
    else:
        row.value = value


def _serialize_settings(db: Session) -> dict:
    settings = get_settings()
    cfg = get_effective_config(db)

    db_mask_row = db.get(AppSetting, "device_token_mask")
    db_hash_row = db.get(AppSetting, "device_token_hash")

    if db_hash_row and db_hash_row.value:
        device_auth_configured = True
        device_token_masked = db_mask_row.value if db_mask_row else "••••"
    else:
        device_auth_configured = settings.device_auth_configured
        device_token_masked = mask_token(settings.device_auth_token)

    return {
        "stt_model": cfg.stt_model,
        "chat_model": cfg.chat_model,
        "tts_model": cfg.tts_model,
        "tts_voice": cfg.tts_voice,
        "tts_instructions": cfg.tts_instructions,
        "max_answer_words": cfg.max_answer_words,
        "memory_window": cfg.memory_window,
        "openai_configured": settings.ai_configured,
        "device_auth_configured": device_auth_configured,
        "device_token_masked": device_token_masked,
        "elevenlabs_pool": get_elevenlabs_pool_status(),
        "options": {
            "stt_models": SUPPORTED_STT_MODELS,
            "chat_models": SUPPORTED_CHAT_MODELS,
            "tts_models": SUPPORTED_TTS_MODELS,
            "tts_voices": SUPPORTED_TTS_VOICES,
        },
    }


@router.get("/settings")
def get_runtime_settings(
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Return non-secret AI model, voice, memory, and masked device auth status."""
    return _serialize_settings(db)


@router.put("/settings")
def update_runtime_settings(
    payload: SettingsUpdateRequest,
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Persist runtime AI and device security settings without ever returning secrets."""
    updates = {
        "stt_model": payload.stt_model,
        "chat_model": payload.chat_model,
        "tts_model": payload.tts_model,
        "tts_voice": payload.tts_voice,
        "tts_instructions": payload.tts_instructions,
    }
    for key, val in updates.items():
        if val is not None:
            cleaned = val.strip()
            if not cleaned:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Setting '{key}' cannot be blank.",
                )
            _upsert_setting(db, key, cleaned)

    if payload.max_answer_words is not None:
        _upsert_setting(db, "max_answer_words", str(payload.max_answer_words))
    if payload.memory_window is not None:
        _upsert_setting(db, "memory_window", str(payload.memory_window))

    if payload.new_device_auth_token is not None:
        raw_token = payload.new_device_auth_token.strip()
        _upsert_setting(db, "device_token_hash", hash_token(raw_token))
        _upsert_setting(db, "device_token_mask", mask_token(raw_token))

    db.commit()
    return _serialize_settings(db)


@router.post("/settings/elevenlabs/reset")
def reset_elevenlabs_pool(
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Clear ElevenLabs key cooldowns so all configured API keys can be retried."""
    reset_elevenlabs_key_pool()
    return _serialize_settings(db)
