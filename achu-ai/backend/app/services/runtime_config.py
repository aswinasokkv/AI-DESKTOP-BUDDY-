"""Shared AI client factories and runtime configuration helpers."""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Dict, List, Tuple

from fastapi import HTTPException, status
from google import genai
from google.genai import types as genai_types
from openai import OpenAI
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.models import AppSetting

GEMINI_FALLBACK_MODELS: List[str] = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
]

_OPENAI_CLIENT_CACHE: Dict[str, OpenAI] = {}
_GEMINI_CLIENT_CACHE: Dict[str, genai.Client] = {}


@dataclass(frozen=True)
class EffectiveRuntimeConfig:
    """Resolved non-secret runtime settings combining env defaults and DB overrides."""

    provider: str
    stt_model: str
    chat_model: str
    tts_model: str
    tts_voice: str
    tts_instructions: str
    max_answer_words: int
    memory_window: int


def get_effective_config(db: Session) -> EffectiveRuntimeConfig:
    """Load runtime AI configuration from DB overrides with env var fallbacks."""
    settings = get_settings()
    rows: Dict[str, str] = {
        row.key: row.value
        for row in db.query(AppSetting).all()
    }

    def _int_val(key: str, default: int, minimum: int, maximum: int) -> int:
        raw = rows.get(key)
        if raw is None:
            return default
        try:
            parsed = int(raw)
        except ValueError:
            return default
        return max(minimum, min(maximum, parsed))

    provider = settings.resolved_provider
    if provider == "gemini":
        default_stt = settings.gemini_stt_model
        default_chat = settings.gemini_chat_model
        default_tts = (
            settings.elevenlabs_model_id
            if settings.elevenlabs_configured
            else settings.gemini_tts_model
        )
        default_voice = (
            settings.elevenlabs_voice_id
            if settings.elevenlabs_configured
            else settings.gemini_tts_voice
        )
    else:
        default_stt = settings.openai_stt_model
        default_chat = settings.openai_chat_model
        default_tts = (
            settings.elevenlabs_model_id
            if settings.elevenlabs_configured
            else settings.openai_tts_model
        )
        default_voice = (
            settings.elevenlabs_voice_id
            if settings.elevenlabs_configured
            else settings.openai_tts_voice
        )

    return EffectiveRuntimeConfig(
        provider=provider,
        stt_model=rows.get("stt_model") or default_stt,
        chat_model=rows.get("chat_model") or default_chat,
        tts_model=rows.get("tts_model") or default_tts,
        tts_voice=rows.get("tts_voice") or default_voice,
        tts_instructions=rows.get("tts_instructions") or settings.openai_tts_instructions,
        max_answer_words=_int_val("max_answer_words", settings.max_answer_words, 15, 500),
        memory_window=_int_val("memory_window", settings.default_memory_window, 0, 50),
    )


def get_openai_client() -> OpenAI:
    """Create or reuse a cached OpenAI SDK client or raise 503 if API key is missing."""
    settings = get_settings()
    if not settings.openai_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="OPENAI_API_KEY is not configured on the backend server.",
        )
    key = settings.openai_api_key.strip()
    cached = _OPENAI_CLIENT_CACHE.get(key)
    if cached is not None:
        return cached
    client = OpenAI(
        api_key=key,
        timeout=settings.openai_timeout_seconds,
        max_retries=1,
    )
    _OPENAI_CLIENT_CACHE[key] = client
    return client


def get_gemini_client() -> genai.Client:
    """Create or reuse a cached Google GenAI SDK client or raise 503 if API key is missing."""
    settings = get_settings()
    if not settings.gemini_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GEMINI_API_KEY is not configured on the backend server.",
        )
    key = settings.gemini_api_key.strip()
    cache_key = f"{key}:{settings.gemini_timeout_ms}"
    cached = _GEMINI_CLIENT_CACHE.get(cache_key)
    if cached is not None:
        return cached
    client = genai.Client(
        api_key=key,
        http_options=genai_types.HttpOptions(timeout=settings.gemini_timeout_ms),
    )
    _GEMINI_CLIENT_CACHE[cache_key] = client
    return client


def _is_transient_gemini_error(exc: Exception) -> bool:
    if isinstance(exc, TimeoutError):
        return True
    msg = str(exc).upper()
    return any(
        code in msg
        for code in (
            "503",
            "504",
            "UNAVAILABLE",
            "429",
            "RESOURCE_EXHAUSTED",
            "OVERLOADED",
            "DEADLINE_EXCEEDED",
            "TIMEOUT",
            "TIMED OUT",
        )
    )


def generate_gemini_with_fallback(
    client: genai.Client,
    primary_model: str,
    contents: object,
    config: object = None,
) -> Tuple[object, str]:
    """Call Gemini generate_content with quick retry and automatic fallback on 503/429 spikes."""
    candidates: List[str] = [primary_model]
    for fallback in GEMINI_FALLBACK_MODELS:
        if fallback not in candidates:
            candidates.append(fallback)

    last_exc: Exception | None = None
    for idx, model_name in enumerate(candidates):
        attempts = 2 if idx == 0 else 1
        for attempt in range(attempts):
            try:
                kwargs: dict = {"model": model_name, "contents": contents}
                if config is not None:
                    kwargs["config"] = config
                resp = client.models.generate_content(**kwargs)
                return resp, model_name
            except Exception as exc:
                last_exc = exc
                err_upper = str(exc).upper()
                has_thinking = getattr(config, "thinking_config", None) is not None
                if config is not None and has_thinking and (
                    "THINKING" in err_upper
                    or "INVALID_ARGUMENT" in err_upper
                    or "400" in err_upper
                ):
                    try:
                        stripped_cfg = config.model_copy(update={"thinking_config": None})
                        kwargs["config"] = stripped_cfg
                        resp = client.models.generate_content(**kwargs)
                        return resp, model_name
                    except Exception as inner_exc:
                        last_exc = inner_exc
                if not _is_transient_gemini_error(last_exc):
                    raise
                if attempt + 1 < attempts:
                    time.sleep(0.15)

    assert last_exc is not None
    raise last_exc
