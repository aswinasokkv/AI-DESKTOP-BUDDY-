"""Pytest fixtures for isolated database, security config, and FastAPI TestClient."""

from __future__ import annotations

import io
import math
import struct
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


def build_sine_wav_bytes(
    sample_rate: int = 16000,
    channels: int = 1,
    duration_seconds: float = 0.5,
    frequency_hz: float = 440.0,
) -> bytes:
    """Generate a valid in-memory PCM WAV sine wave for audio tests."""
    num_frames = int(sample_rate * duration_seconds)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_frames):
            sample = int(12000 * math.sin(2.0 * math.pi * frequency_hz * (i / sample_rate)))
            packed = struct.pack("<h", sample)
            frames.extend(packed * channels)
        wf.writeframes(bytes(frames))
    return buf.getvalue()


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated TestClient backed by a fresh temporary SQLite database."""
    db_file = tmp_path / "test_achu.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("AI_PROVIDER", "openai")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-super-secret-key-9999")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("ELEVENLABS_API_KEY", "")
    monkeypatch.setenv("ELEVENLABS_API_KEYS", "")
    monkeypatch.setenv("SERPER_API_KEY", "")
    monkeypatch.setenv("DEVICE_AUTH_TOKEN", "device-secret-token-abcdef")
    monkeypatch.setenv("DASHBOARD_ACCESS_TOKEN", "")
    monkeypatch.setenv("RATE_LIMIT_REQUESTS", "200")
    monkeypatch.setenv("RATE_LIMIT_WINDOW_SECONDS", "60")

    from app.config import get_settings
    from app.database.database import init_db, reset_engine
    from app.security.authentication import rate_limiter
    from app.services.text_to_speech import reset_elevenlabs_key_pool

    get_settings.cache_clear()
    reset_engine()
    rate_limiter.reset()
    reset_elevenlabs_key_pool()
    init_db()

    from app.main import app

    with TestClient(app) as test_client:
        yield test_client

    reset_engine()
    get_settings.cache_clear()
    rate_limiter.reset()
    reset_elevenlabs_key_pool()
