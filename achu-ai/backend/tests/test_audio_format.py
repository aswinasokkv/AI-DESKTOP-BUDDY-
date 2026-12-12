"""Unit tests for WAV audio validation and FFmpeg 16 kHz mono s16le PCM conversion."""

from __future__ import annotations

import struct

import pytest
from fastapi import HTTPException

from app.services.audio_converter import (
    convert_audio_to_pcm,
    resolve_ffmpeg_binary,
    validate_wav_audio,
)
from tests.conftest import build_sine_wav_bytes


def test_validate_wav_accepts_valid_audio(client) -> None:
    wav_bytes = build_sine_wav_bytes(sample_rate=16000, channels=1, duration_seconds=0.4)
    meta = validate_wav_audio(wav_bytes)
    assert meta.sample_rate == 16000
    assert meta.channels == 1
    assert meta.sample_width_bytes == 2
    assert meta.duration_seconds == pytest.approx(0.4, abs=0.02)


def test_validate_wav_rejects_empty_and_non_wav(client) -> None:
    with pytest.raises(HTTPException) as empty_exc:
        validate_wav_audio(b"")
    assert empty_exc.value.status_code == 400

    with pytest.raises(HTTPException) as bad_exc:
        validate_wav_audio(b"NOT_A_WAV_FILE_" * 10)
    assert bad_exc.value.status_code == 400


def test_validate_wav_rejects_oversized_upload(client) -> None:
    wav_bytes = build_sine_wav_bytes(sample_rate=16000, channels=1, duration_seconds=0.2)
    with pytest.raises(HTTPException) as exc:
        validate_wav_audio(wav_bytes, max_bytes=100)
    assert exc.value.status_code == 413


def test_ffmpeg_converts_stereo_44k_to_headerless_16k_mono_s16le(client) -> None:
    assert resolve_ffmpeg_binary() is not None, "FFmpeg binary must be available for audio conversion"

    # 0.5s stereo 44.1 kHz WAV input
    stereo_wav = build_sine_wav_bytes(sample_rate=44100, channels=2, duration_seconds=0.5)
    pcm_bytes = convert_audio_to_pcm(stereo_wav, input_format="wav")

    # Must NOT contain a RIFF/WAV header
    assert not pcm_bytes.startswith(b"RIFF")
    assert b"WAVE" not in pcm_bytes[:16]

    # 0.5s at 16,000 Hz * 1 channel * 2 bytes/sample = 16,000 bytes
    assert len(pcm_bytes) % 2 == 0
    assert len(pcm_bytes) == pytest.approx(16000, abs=640)

    # Confirm samples decode cleanly as signed 16-bit little-endian integers with real audio energy
    samples = struct.unpack(f"<{len(pcm_bytes) // 2}h", pcm_bytes)
    assert max(abs(s) for s in samples) > 1000
