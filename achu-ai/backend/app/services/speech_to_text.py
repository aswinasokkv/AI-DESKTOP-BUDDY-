"""Speech-to-Text service supporting OpenAI and Gemini audio transcription."""

from __future__ import annotations

import io
import time
from dataclasses import dataclass
from typing import Optional

from fastapi import HTTPException, status
from google.genai import types as genai_types
from openai import OpenAIError

from app.security.authentication import redact_secrets
from app.services.runtime_config import (
    generate_gemini_with_fallback,
    get_gemini_client,
    get_openai_client,
)


@dataclass(frozen=True)
class TranscriptionResult:
    """Result returned by the speech-to-text stage."""

    text: str
    model: str
    latency_ms: int


def transcribe_wav_audio(
    audio_bytes: bytes,
    model: str,
    filename: str = "robot_audio.wav",
    language: Optional[str] = None,
    provider: str = "openai",
) -> TranscriptionResult:
    """Transcribe WAV audio bytes using OpenAI or Gemini depending on active provider."""
    use_gemini = provider == "gemini" or model.startswith("gemini-")
    started = time.perf_counter()

    if use_gemini:
        client = get_gemini_client()
        lang_hint = f" Expected language: {language.strip()}." if language and language.strip() else ""
        prompt = (
            "Transcribe the spoken audio verbatim in its original language "
            "(English or Malayalam). Return ONLY the transcribed text with no commentary."
            + lang_hint
        )
        try:
            response, _used_model = generate_gemini_with_fallback(
                client=client,
                primary_model=model,
                contents=[
                    prompt,
                    genai_types.Part.from_bytes(data=audio_bytes, mime_type="audio/wav"),
                ],
            )
            transcript = (getattr(response, "text", None) or "").strip()
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Gemini speech-to-text failed: {redact_secrets(str(exc))}",
            ) from exc
    else:
        client = get_openai_client()
        audio_file = io.BytesIO(audio_bytes)
        audio_file.name = filename or "robot_audio.wav"
        try:
            kwargs: dict = {
                "model": model,
                "file": audio_file,
                "prompt": "The speaker may speak in English or Malayalam.",
            }
            if language and language.strip():
                kwargs["language"] = language.strip()
            response = client.audio.transcriptions.create(**kwargs)
            transcript = (getattr(response, "text", None) or "").strip()
        except OpenAIError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Speech-to-text API failed: {redact_secrets(str(exc))}",
            ) from exc

    latency_ms = int((time.perf_counter() - started) * 1000)

    if not transcript:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No speech could be recognized from the audio recording.",
        )

    return TranscriptionResult(text=transcript, model=model, latency_ms=latency_ms)
