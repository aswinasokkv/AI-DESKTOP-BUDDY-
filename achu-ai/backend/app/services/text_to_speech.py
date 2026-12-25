"""Text-to-Speech service supporting ElevenLabs expressive emotions, edge-tts, and OpenAI TTS."""

from __future__ import annotations

import asyncio
import concurrent.futures
import logging
import re
import threading
import time
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import edge_tts
import httpx
from fastapi import HTTPException, status
from openai import OpenAIError

from app.config import get_settings
from app.security.authentication import mask_token, redact_secrets
from app.services.audio_converter import convert_audio_to_pcm
from app.services.http_pool import get_http_client
from app.services.runtime_config import get_openai_client

logger = logging.getLogger("achu_ai.tts")

_MALAYALAM_RE = re.compile(r"[\u0D00-\u0D7F]")
_AUDIO_TAG_RE = re.compile(r"\[[a-zA-Z\s_-]{2,28}\]")
_KEY_POOL_LOCK = threading.Lock()
_PCM_BLOCKED_KEYS: set[str] = set()
# Maps api_key -> (cooldown_until_monotonic, reason)
_EXHAUSTED_KEYS: Dict[str, Tuple[float, str]] = {}
_PREFERRED_KEY: str = ""

_QUOTA_COOLDOWN_SECONDS = 6 * 3600.0
_RATE_LIMIT_COOLDOWN_SECONDS = 60.0

_QUOTA_ERROR_MARKERS = (
    "quota_exceeded",
    "exceeds your quota",
    "character_limit",
    "insufficient_credits",
    "insufficient credit",
    "out of credits",
    "credit",
    "invalid_api_key",
    "detected_unusual_activity",
    "account_suspended",
    "free_tier_disabled",
)


class _ElevenLabsPoolExhaustedError(RuntimeError):
    """Raised internally when all configured ElevenLabs API keys are exhausted or rejected."""


def reset_elevenlabs_key_pool() -> None:
    """Clear cached ElevenLabs key exhaustion states and preferred key pointer."""
    global _PREFERRED_KEY
    with _KEY_POOL_LOCK:
        _EXHAUSTED_KEYS.clear()
        _PCM_BLOCKED_KEYS.clear()
        _PREFERRED_KEY = ""


def _prune_expired_cooldowns_locked(now: float) -> None:
    expired = [k for k, (until, _reason) in _EXHAUSTED_KEYS.items() if now >= until]
    for k in expired:
        _EXHAUSTED_KEYS.pop(k, None)


def _mark_key_exhausted(api_key: str, reason: str, cooldown_seconds: float) -> None:
    now = time.monotonic()
    with _KEY_POOL_LOCK:
        _EXHAUSTED_KEYS[api_key] = (now + cooldown_seconds, reason)
    logger.warning(
        "ElevenLabs key %s marked unavailable (%s); rotating to next key.",
        mask_token(api_key),
        reason,
    )


def _get_ordered_candidate_keys(keys: List[str]) -> List[str]:
    """Return available keys starting with preferred key, followed by any cooled-down keys last."""
    if not keys:
        return []
    now = time.monotonic()
    with _KEY_POOL_LOCK:
        _prune_expired_cooldowns_locked(now)
        preferred = _PREFERRED_KEY
        available = [k for k in keys if k not in _EXHAUSTED_KEYS]
        exhausted = [k for k in keys if k in _EXHAUSTED_KEYS]

    if preferred in available:
        idx = available.index(preferred)
        available = available[idx:] + available[:idx]
    # Only try available keys; if all are marked exhausted, retry all in order in case credits were topped up
    return available if available else exhausted


def get_elevenlabs_pool_status() -> dict:
    """Return non-secret status summary for all configured ElevenLabs API keys."""
    settings = get_settings()
    keys = settings.elevenlabs_api_key_list
    now = time.monotonic()
    with _KEY_POOL_LOCK:
        _prune_expired_cooldowns_locked(now)
        preferred = _PREFERRED_KEY
        exhausted_snapshot = dict(_EXHAUSTED_KEYS)

    active_idx = -1
    if preferred in keys and preferred not in exhausted_snapshot:
        active_idx = keys.index(preferred)
    else:
        for i, key in enumerate(keys):
            if key not in exhausted_snapshot:
                active_idx = i
                break

    key_entries = []
    available_count = 0
    for i, key in enumerate(keys):
        if key in exhausted_snapshot:
            until, reason = exhausted_snapshot[key]
            key_entries.append(
                {
                    "index": i + 1,
                    "masked": mask_token(key),
                    "status": "exhausted",
                    "reason": reason,
                    "retry_in_seconds": max(0, int(until - now)),
                }
            )
        else:
            available_count += 1
            key_entries.append(
                {
                    "index": i + 1,
                    "masked": mask_token(key),
                    "status": "active" if i == active_idx else "standby",
                    "reason": None,
                    "retry_in_seconds": 0,
                }
            )

    return {
        "total_keys": len(keys),
        "available_keys": available_count,
        "exhausted_keys": len(keys) - available_count,
        "active_key_index": active_idx + 1 if active_idx >= 0 else None,
        "active_key_masked": mask_token(keys[active_idx]) if active_idx >= 0 else "",
        "edge_fallback_ready": True,
        "keys": key_entries,
    }


def _is_quota_or_auth_error(status_code: int, body_text: str) -> bool:
    if status_code in (401, 429):
        return True
    lower = (body_text or "").lower()
    if any(marker in lower for marker in _QUOTA_ERROR_MARKERS):
        return True
    return False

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
    global _PREFERRED_KEY
    settings = get_settings()
    all_keys = settings.elevenlabs_api_key_list
    if not all_keys:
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
    body = {
        "text": formatted_text,
        "model_id": resolved_model_id,
        "voice_settings": voice_settings,
    }

    candidate_keys = _get_ordered_candidate_keys(all_keys)
    last_error_detail = "ElevenLabs TTS failed."

    for api_key in candidate_keys:
        headers = {
            "xi-api-key": api_key,
            "Content-Type": "application/json",
        }
        key_fingerprint = api_key[:16]
        with _KEY_POOL_LOCK:
            pcm_blocked = key_fingerprint in _PCM_BLOCKED_KEYS
        formats = ("mp3_44100_128",) if pcm_blocked else ("pcm_16000", "mp3_44100_128")

        rotate_next_key = False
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
                last_error_detail = f"ElevenLabs network error: {redact_secrets(str(exc))}"
                rotate_next_key = True
                break

            if resp.status_code == 200 and resp.content:
                with _KEY_POOL_LOCK:
                    _PREFERRED_KEY = api_key
                    _EXHAUSTED_KEYS.pop(api_key, None)
                return resp.content, out_fmt

            resp_text = resp.text[:400] if resp.text else ""
            detail_msg = redact_secrets(resp_text)
            last_error_detail = f"ElevenLabs TTS API failed ({resp.status_code}): {detail_msg}"

            # If quota/credits/auth failed, mark key exhausted and immediately switch to next key
            if _is_quota_or_auth_error(resp.status_code, resp_text):
                cooldown = (
                    _RATE_LIMIT_COOLDOWN_SECONDS
                    if resp.status_code == 429 and "quota" not in resp_text.lower()
                    else _QUOTA_COOLDOWN_SECONDS
                )
                reason = (
                    f"HTTP {resp.status_code} quota/credits exhausted"
                    if resp.status_code in (401, 402, 403, 400) or "quota" in resp_text.lower()
                    else "HTTP 429 rate limited"
                )
                _mark_key_exhausted(api_key, reason, cooldown)
                rotate_next_key = True
                break

            # On free tier, pcm_16000 may be blocked due to output format tier; retry MP3 on same key
            if out_fmt == "pcm_16000" and resp.status_code in (400, 402, 403):
                with _KEY_POOL_LOCK:
                    _PCM_BLOCKED_KEYS.add(key_fingerprint)
                continue

            # If MP3 also fails with 402/403 (e.g. payment/tier/quota), rotate key
            if resp.status_code in (401, 402, 403, 429):
                _mark_key_exhausted(api_key, f"HTTP {resp.status_code}", _QUOTA_COOLDOWN_SECONDS)
                rotate_next_key = True
                break

            if resp.status_code >= 500:
                rotate_next_key = True
                break

            # Non-recoverable 400 (e.g. bad voice ID or invalid request)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=last_error_detail,
            )

        if rotate_next_key:
            continue

    raise _ElevenLabsPoolExhaustedError(last_error_detail)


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
        try:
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
        except _ElevenLabsPoolExhaustedError as exc:
            logger.warning(
                "All ElevenLabs API keys exhausted (%s); automatically falling back to edge-tts.",
                exc,
            )
            use_edge_tts = True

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
