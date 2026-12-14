"""Audio validation and FFmpeg conversion to 16 kHz mono signed 16-bit little-endian raw PCM."""

from __future__ import annotations

import io
import os
import shutil
import subprocess
import wave
from dataclasses import dataclass
from functools import lru_cache
from typing import Optional

from fastapi import HTTPException, status

from app.config import get_settings


@dataclass(frozen=True)
class WavMetadata:
    """Validated WAV container metadata."""

    channels: int
    sample_rate: int
    sample_width_bytes: int
    frame_count: int
    duration_seconds: float


@lru_cache(maxsize=1)
def resolve_ffmpeg_binary() -> Optional[str]:
    """Locate FFmpeg binary via FFMPEG_PATH, system PATH, or imageio-ffmpeg fallback."""
    settings = get_settings()
    if settings.ffmpeg_path and os.path.isfile(settings.ffmpeg_path):
        return settings.ffmpeg_path

    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg

    try:
        import imageio_ffmpeg  # type: ignore

        bundled = imageio_ffmpeg.get_ffmpeg_exe()
        if bundled and os.path.isfile(bundled):
            return bundled
    except Exception:
        return None

    return None


def validate_wav_audio(audio_bytes: bytes, max_bytes: Optional[int] = None) -> WavMetadata:
    """Validate upload size, RIFF/WAVE header, and readable PCM audio frames."""
    settings = get_settings()
    limit = max_bytes if max_bytes is not None else settings.max_audio_upload_bytes

    if not audio_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Audio payload is empty.",
        )

    if len(audio_bytes) > limit:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Audio file exceeds maximum allowed size of {limit} bytes.",
        )

    if len(audio_bytes) < 44 or audio_bytes[:4] != b"RIFF" or audio_bytes[8:12] != b"WAVE":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid audio format. Expected a valid RIFF/WAVE (.wav) file.",
        )

    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
            channels = wf.getnchannels()
            sample_width = wf.getsampwidth()
            sample_rate = wf.getframerate()
            frame_count = wf.getnframes()
    except wave.Error as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Malformed WAV audio header: {exc}",
        ) from exc

    if channels < 1 or sample_rate < 8000 or sample_width < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported WAV parameters (channels, sample rate, or bit depth).",
        )

    if frame_count <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="WAV file contains zero audio frames.",
        )

    duration = frame_count / float(sample_rate)
    if duration < 0.05:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Audio recording is too short to process.",
        )

    return WavMetadata(
        channels=channels,
        sample_rate=sample_rate,
        sample_width_bytes=sample_width,
        frame_count=frame_count,
        duration_seconds=round(duration, 3),
    )


def convert_audio_to_pcm(
    audio_bytes: bytes,
    input_format: str = "wav",
    sample_rate: Optional[int] = None,
    channels: Optional[int] = None,
) -> bytes:
    """Convert audio bytes into headerless 16 kHz mono signed 16-bit little-endian raw PCM via FFmpeg."""
    if not audio_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot convert empty audio data.",
        )

    ffmpeg_bin = resolve_ffmpeg_binary()
    if not ffmpeg_bin:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="FFmpeg binary is not available on the server.",
        )

    settings = get_settings()
    target_rate = sample_rate or settings.target_sample_rate
    target_channels = channels or settings.target_channels

    cmd = [
        ffmpeg_bin,
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        input_format,
        "-i",
        "pipe:0",
        "-acodec",
        "pcm_s16le",
        "-ac",
        str(target_channels),
        "-ar",
        str(target_rate),
        "-f",
        "s16le",
        "pipe:1",
    ]

    try:
        proc = subprocess.run(
            cmd,
            input=audio_bytes,
            capture_output=True,
            timeout=30,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="FFmpeg audio conversion timed out.",
        ) from exc
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to execute FFmpeg: {exc}",
        ) from exc

    if proc.returncode != 0:
        err_msg = proc.stderr.decode("utf-8", errors="replace").strip() or "Unknown FFmpeg error"
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Audio conversion failed: {err_msg}",
        )

    pcm_bytes = proc.stdout
    if not pcm_bytes:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="FFmpeg produced empty PCM output.",
        )

    # Ensure exact 16-bit sample alignment (2 bytes per sample)
    if len(pcm_bytes) % 2 != 0:
        pcm_bytes = pcm_bytes[:-1]

    return pcm_bytes
