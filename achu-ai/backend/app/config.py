"""Runtime configuration loaded strictly from backend environment variables."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


SUPPORTED_TTS_VOICES = [
    "JBFqnCBsd6RMkjVDRZzb",
    "EXAVITQu4vr4xnSDxMaL",
    "IKne3meq5aSn9XLyUdCD",
    "XrExE9yKIg1WjnnlVkGX",
    "CwhRBWXzGAHq8TQ4Fs17",
    "ufIE5LzEQaxC6o6nZyLw",
    "en-IN-NeerjaNeural",
    "en-IN-PrabhatNeural",
    "ml-IN-SobhanaNeural",
    "ml-IN-MidhunNeural",
    "alloy",
    "ash",
    "ballad",
    "coral",
    "echo",
    "fable",
    "nova",
    "onyx",
    "sage",
    "shimmer",
    "verse",
]

SUPPORTED_CHAT_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gpt-4.1-mini",
    "gpt-4.1",
    "gpt-4o-mini",
    "gpt-4o",
]

SUPPORTED_STT_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gpt-4o-mini-transcribe",
    "gpt-4o-transcribe",
    "whisper-1",
]

SUPPORTED_TTS_MODELS = [
    "eleven_turbo_v2_5",
    "eleven_flash_v2_5",
    "eleven_v3",
    "eleven_v4",
    "eleven_v4_turbo",
    "eleven_multilingual_v2",
    "edge-tts",
    "gpt-4o-mini-tts",
    "tts-1",
    "tts-1-hd",
]


_DEFAULT_ENV_FILE = str(Path(__file__).resolve().parents[1] / ".env")


class Settings(BaseSettings):
    """Application settings bound to environment variables / .env."""

    model_config = SettingsConfigDict(
        env_file=os.getenv("ENV_FILE", _DEFAULT_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = Field(default="ACHU AI Control Center API")
    environment: str = Field(default="development")
    log_level: str = Field(default="INFO")

    # Provider selection: "auto" | "openai" | "gemini"
    ai_provider: str = Field(default="auto")

    # Secrets (never returned to frontend or firmware)
    openai_api_key: str = Field(default="")
    gemini_api_key: str = Field(default="")
    elevenlabs_api_key: str = Field(default="")
    elevenlabs_api_keys: str = Field(default="")
    serper_api_key: str = Field(default="")
    elevenlabs_voice_id: str = Field(default="JBFqnCBsd6RMkjVDRZzb")
    elevenlabs_model_id: str = Field(default="eleven_turbo_v2_5")
    device_auth_token: str = Field(default="")
    dashboard_access_token: str = Field(default="")

    # Configurable OpenAI models
    openai_stt_model: str = Field(default="gpt-4o-mini-transcribe")
    openai_chat_model: str = Field(default="gpt-4.1-mini")
    openai_tts_model: str = Field(default="gpt-4o-mini-tts")
    openai_tts_voice: str = Field(default="alloy")
    openai_tts_instructions: str = Field(
        default=(
            "Speak in a warm, natural, friendly Indian English tone that is "
            "clear and concise for a small desktop robot speaker."
        )
    )

    # Configurable Gemini + edge-tts models
    gemini_stt_model: str = Field(default="gemini-3.5-flash-lite")
    gemini_chat_model: str = Field(default="gemini-3.5-flash-lite")
    gemini_tts_model: str = Field(default="edge-tts")
    gemini_tts_voice: str = Field(default="en-IN-NeerjaNeural")

    openai_timeout_seconds: float = Field(default=45.0, ge=5.0, le=180.0)
    gemini_timeout_ms: int = Field(default=12000, ge=3000, le=60000)

    # Audio & pipeline constraints
    max_audio_upload_bytes: int = Field(default=5 * 1024 * 1024, ge=1024)
    target_sample_rate: int = Field(default=16000)
    target_channels: int = Field(default=1)
    target_bit_depth: int = Field(default=16)
    max_answer_words: int = Field(default=75, ge=15, le=500)
    default_memory_window: int = Field(default=12, ge=0, le=50)
    ffmpeg_path: str = Field(default="")

    # Persistence (SQLite locally or /tmp on Vercel serverless; PostgreSQL recommended in production)
    database_url: str = Field(
        default="sqlite:////tmp/achu_ai.db" if os.getenv("VERCEL") else "sqlite:///./achu_ai.db"
    )

    # Security & telemetry
    rate_limit_requests: int = Field(default=60, ge=1)
    rate_limit_window_seconds: int = Field(default=60, ge=1)
    robot_heartbeat_ttl_seconds: int = Field(default=65, ge=5)
    cors_origins: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173"
    )

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [item.strip() for item in self.cors_origins.split(",") if item.strip()]
        vercel_url = os.getenv("VERCEL_URL", "").strip()
        if vercel_url:
            origin = vercel_url if vercel_url.startswith("http") else f"https://{vercel_url}"
            if origin not in origins:
                origins.append(origin)
        return origins or ["http://localhost:5173"]

    @property
    def openai_configured(self) -> bool:
        return bool(self.openai_api_key and self.openai_api_key.strip())

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key and self.gemini_api_key.strip())

    @property
    def elevenlabs_api_key_list(self) -> List[str]:
        """Return deduplicated ordered list of ElevenLabs API keys from ELEVENLABS_API_KEYS and ELEVENLABS_API_KEY."""
        seen: set[str] = set()
        keys: List[str] = []
        for raw_source in (self.elevenlabs_api_keys, self.elevenlabs_api_key):
            if not raw_source:
                continue
            normalized = raw_source.replace("\n", ",").replace(";", ",")
            for item in normalized.split(","):
                cleaned = item.strip().strip('"').strip("'")
                if cleaned and cleaned not in seen:
                    seen.add(cleaned)
                    keys.append(cleaned)
        return keys

    @property
    def elevenlabs_configured(self) -> bool:
        return bool(self.elevenlabs_api_key_list)

    @property
    def search_configured(self) -> bool:
        return bool(self.serper_api_key and self.serper_api_key.strip())

    @property
    def resolved_provider(self) -> str:
        choice = (self.ai_provider or "auto").strip().lower()
        if choice in ("openai", "gemini"):
            return choice
        if self.gemini_configured and not self.openai_configured:
            return "gemini"
        return "openai"

    @property
    def ai_configured(self) -> bool:
        if self.resolved_provider == "gemini":
            return self.gemini_configured
        return self.openai_configured

    @property
    def device_auth_configured(self) -> bool:
        return bool(
            self.device_auth_token
            and self.device_auth_token.strip()
            and self.device_auth_token != "change-me-to-a-strong-device-token"
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
