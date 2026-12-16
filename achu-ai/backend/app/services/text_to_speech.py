"""Text-to-Speech service supporting ElevenLabs expressive emotions, edge-tts, and OpenAI TTS."""

from __future__ import annotations

import asyncio
import concurrent.futures
import re
import time
from dataclasses import dataclass
from typing import Dict, Optional

import edge_tts
import httpx
from fastapi import HTTPException, status
from openai import OpenAIError

from app.config import get_settings
from app.security.authentication import redact_secrets
from app.services.audio_converter import convert_audio_to_pcm
from app.services.http_pool import get_http_client
from app.services.runtime_config import get_openai_client

_MALAYALAM_RE = re.compile(r"[\u0D00-\u0D7F]")
_AUDIO_TAG_RE = re.compile(r"\[[a-zA-Z\s_-]{2,28}\]")
_PCM_BLOCKED_KEYS: set[str] = set()

_OPENAI_VOICES = {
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
}

EMOTION_PROFILES: Dict[str, dict] = {
    "happy": {
        "tag": "[cheerfully]",
        "v3_stability": 0.0,
        "v2_stability": 0.35,
        "style": 0.70,
        "similarity": 0.80,
    },
    "excited": {
        "tag": "[excited]",
        "v3_stability": 0.0,
        "v2_stability": 0.28,
        "style": 0.85,
        "similarity": 0.82,
    },
    "warm": {
        "tag": "[warmly]",
        "v3_stability": 0.5,
        "v2_stability": 0.48,
        "style": 0.55,
        "similarity": 0.80,
    },
    "curious": {
        "tag": "[curiously]",
        "v3_stability": 0.5,
        "v2_stability": 0.40,
        "style": 0.60,
        "similarity": 0.78,
    },
    "playful": {
        "tag": "[playfully]",
        "v3_stability": 0.0,
        "v2_stability": 0.32,
        "style": 0.75,
        "similarity": 0.80,
    },
    "empathetic": {
        "tag": "[sympathetically]",
        "v3_stability": 0.5,
        "v2_stability": 0.52,
        "style": 0.50,
        "similarity": 0.82,
    },
    "calm": {
        "tag": "[calmly]",
        "v3_stability": 0.5,
        "v2_stability": 0.72,
        "style": 0.25,
        "similarity": 0.76,
    },
    "whisper": {
        "tag": "[whispers]",
        "v3_stability": 0.0,
        "v2_stability": 0.40,
        "style": 0.60,
        "similarity": 0.80,
    },
    "sleepy": {
        "tag": "[sighs] [tiredly]",
        "v3_stability": 0.5,
        "v2_stability": 0.78,
        "style": 0.20,
        "similarity": 0.75,
    },
    "neutral": {
        "tag": "",
        "v3_stability": 0.5,
        "v2_stability": 0.50,
        "style": 0.35,
        "similarity": 0.75,
    },
}


@dataclass(frozen=True)
class TTSResult:
    """Result from text-to-speech generation and FFmpeg PCM conversion."""

    pcm_bytes: bytes
    model: str
    voice: str
    emotion: str
    latency_ms: int


def _strip_audio_tags(text: str) -> str:
    cleaned = _AUDIO_TAG_RE.sub("", text)
    return " ".join(cleaned.split()).strip() or text.strip()


def _format_elevenlabs_text(text: str, model_id: str, emotion: str) -> str:
    supports_audio_tags = model_id.startswith(("eleven_v3", "eleven_v4"))
    if not supports_audio_tags:
        return _strip_audio_tags(text)

    # If user already placed ElevenLabs audio tags like [laughs] or [excited], preserve them
    if _AUDIO_TAG_RE.search(text):
        return text

    profile = EMOTION_PROFILES.get(emotion, EMOTION_PROFILES["warm"])
    prefix = profile["tag"]
    return f"{prefix} {text}".strip() if prefix else text


def _resolve_edge_voice(text: str, requested_voice: str) -> str:
    """Select an appropriate Indian English or Malayalam neural voice for edge-tts."""
    has_malayalam = bool(_MALAYALAM_RE.search(text))
    if has_malayalam:
        if "Prabhat" in requested_voice or "Midhun" in requested_voice or requested_voice in ("onyx", "echo"):
            return "ml-IN-MidhunNeural"
        return "ml-IN-SobhanaNeural"

    if requested_voice.endswith("Neural"):
        return requested_voice
    if requested_voice in ("onyx", "echo"):
        return "en-IN-PrabhatNeural"
    return "en-IN-NeerjaNeural"


async def _synthesize_edge_mp3(text: str, voice: str) -> bytes:
    communicate = edge_tts.Communicate(text=text, voice=voice)
    chunks = bytearray()
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.extend(chunk["data"])
    return bytes(chunks)


def _run_edge_tts_sync(text: str, voice: str) -> bytes:
    try:
        asyncio.get_running_loop()
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            return pool.submit(asyncio.run, _synthesize_edge_mp3(text, voice)).result(timeout=30)
    except RuntimeError:
        return asyncio.run(_synthesize_edge_mp3(text, voice))


def _synthesize_elevenlabs_audio(
    text: str,
    voice_id: str,
    model_id: str,
    emotion: str,
) -> tuple[bytes, str]:
    settings = get_settings()
    if not settings.elevenlabs_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ELEVENLABS_API_KEY is not configured on the backend server.",
        )

    resolved_voice_id = (voice_id or settings.elevenlabs_voice_id).strip()
    resolved_model_id = (
        settings.elevenlabs_model_id
        if model_id == "elevenlabs"
        else (model_id or settings.elevenlabs_model_id)
    )
    profile = EMOTION_PROFILES.get(emotion, EMOTION_PROFILES["warm"])
    formatted_text = _format_elevenlabs_text(text, resolved_model_id, emotion)

    is_v3_or_v4 = resolved_model_id.startswith(("eleven_v3", "eleven_v4"))
    voice_settings: dict = {
        "stability": profile["v3_stability"] if is_v3_or_v4 else profile["v2_stability"],
        "similarity_boost": profile["similarity"],
    }
    if resolved_model_id == "eleven_multilingual_v2":
        voice_settings["style"] = profile["style"]
        voice_settings["use_speaker_boost"] = True

    url = f"https://api.elevenlabs.io/v1/text-to-speech/{resolved_voice_id}"
    http_client = get_http_client()
    headers = {
        "xi-api-key": settings.elevenlabs_api_key.strip(),
        "Content-Type": "application/json",
    }
    body = {
        "text": formatted_text,
        "model_id": resolved_model_id,
        "voice_settings": voice_settings,
    }

    # Prefer direct 16kHz mono s16le PCM to skip FFmpeg transcoding overhead; fall back to MP3 if restricted
    api_key = settings.elevenlabs_api_key.strip()
    key_fingerprint = api_key[:12]
    formats = (
        ("mp3_44100_128",)
        if key_fingerprint in _PCM_BLOCKED_KEYS
        else ("pcm_16000", "mp3_44100_128")
    )
    for out_fmt in formats:
        params: dict = {"output_format": out_fmt}
        if not is_v3_or_v4:
            params["optimize_streaming_latency"] = 4
        try:
            resp = http_client.post(
                url,
                params=params,
                headers=headers,
                json=body,
                timeout=min(settings.openai_timeout_seconds, 20.0),
            )
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"ElevenLabs network error: {redact_secrets(str(exc))}",
            ) from exc

        if resp.status_code == 200 and resp.content:
            return resp.content, out_fmt

        if out_fmt == "pcm_16000" and resp.status_code in (400, 402, 403):
            _PCM_BLOCKED_KEYS.add(key_fingerprint)
            continue

        if resp.status_code >= 400:
            detail_msg = redact_secrets(resp.text[:300])
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"ElevenLabs TTS API failed ({resp.status_code}): {detail_msg}",
            )

    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail="ElevenLabs returned empty audio.",
    )


def synthesize_speech_pcm(
    text: str,
    model: str,
    voice: str,
    instructions: Optional[str] = None,
    provider: str = "openai",
    emotion: Optional[str] = None,
) -> TTSResult:
    """Generate speech via ElevenLabs, edge-tts, or OpenAI and convert to 16 kHz mono s16le PCM."""
    cleaned = text.strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot synthesize speech from empty text.",
        )

    resolved_emotion = (emotion or "warm").lower().strip()
    if resolved_emotion not in EMOTION_PROFILES:
        resolved_emotion = "warm"

    is_custom_voice_id = bool(voice and not voice.endswith("Neural") and voice not in _OPENAI_VOICES)
    use_elevenlabs = model.startswith("eleven") or is_custom_voice_id
    use_edge_tts = not use_elevenlabs and (
        model == "edge-tts" or (provider == "gemini" and not model.startswith(("tts-", "gpt-")))
    )
    started = time.perf_counter()

    if use_elevenlabs:
        settings = get_settings()
        target_voice = (
            voice if (voice and voice not in _OPENAI_VOICES and not voice.endswith("Neural")) else settings.elevenlabs_voice_id
        )
        raw_audio, out_fmt = _synthesize_elevenlabs_audio(cleaned, target_voice, model, resolved_emotion)
        if out_fmt == "pcm_16000":
            pcm_bytes = raw_audio[: len(raw_audio) - (len(raw_audio) % 2)]
        else:
            pcm_bytes = convert_audio_to_pcm(raw_audio, input_format="mp3")
        latency_ms = int((time.perf_counter() - started) * 1000)
        return TTSResult(
            pcm_bytes=pcm_bytes,
            model=model,
            voice=target_voice,
            emotion=resolved_emotion,
            latency_ms=latency_ms,
        )

    plain_text = _strip_audio_tags(cleaned)

    if use_edge_tts:
        resolved_voice = _resolve_edge_voice(plain_text, voice)
        try:
            mp3_bytes = _run_edge_tts_sync(plain_text, resolved_voice)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Edge TTS synthesis failed: {redact_secrets(str(exc))}",
            ) from exc

        if not mp3_bytes:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Edge TTS returned empty audio.",
            )

        pcm_bytes = convert_audio_to_pcm(mp3_bytes, input_format="mp3")
        latency_ms = int((time.perf_counter() - started) * 1000)
        return TTSResult(
            pcm_bytes=pcm_bytes,
            model="edge-tts",
            voice=resolved_voice,
            emotion=resolved_emotion,
            latency_ms=latency_ms,
        )

    client = get_openai_client()
    try:
        kwargs: dict = {
            "model": model,
            "voice": voice,
            "input": plain_text,
            "response_format": "wav",
        }
        if "4o" in model:
            tone_note = f"Deliver the line with a {resolved_emotion} emotional expression."
            kwargs["instructions"] = f"{instructions or ''} {tone_note}".strip()

        speech_response = client.audio.speech.create(**kwargs)
        wav_bytes = speech_response.read()
    except OpenAIError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Text-to-speech API failed: {redact_secrets(str(exc))}",
        ) from exc

    pcm_bytes = convert_audio_to_pcm(wav_bytes, input_format="wav")
    latency_ms = int((time.perf_counter() - started) * 1000)

    return TTSResult(
        pcm_bytes=pcm_bytes,
        model=model,
        voice=voice,
        emotion=resolved_emotion,
        latency_ms=latency_ms,
    )
