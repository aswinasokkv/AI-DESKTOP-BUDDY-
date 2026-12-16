"""Robot voice pipeline, TTS, Voice Lab, and robot telemetry endpoints."""

from __future__ import annotations

import asyncio
import base64
import json
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal, Optional
from urllib.parse import quote

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.database import get_db, get_session_factory
from app.database.models import ConversationSession, DeviceStatus, Message
from app.routes.conversations import get_analytics
from app.routes.health import get_uptime_seconds, health_check
from app.routes.settings import get_runtime_settings
from app.security.authentication import apply_rate_limit, require_dashboard_auth, require_device_auth
from app.services.ai_chat import generate_ai_reply, generate_voice_reply_single_pass
from app.services.audio_converter import validate_wav_audio
from app.services.conversation_store import (
    get_recent_history,
    record_conversation_turn,
    upsert_device_status,
)
from app.services.realtime_bus import realtime_bus
from app.services.runtime_config import EffectiveRuntimeConfig, get_effective_config
from app.services.speech_to_text import transcribe_wav_audio
from app.services.text_to_speech import synthesize_speech_pcm

router = APIRouter(prefix="/api", tags=["robot"])

VALID_ROBOT_STATES = {
    "listening",
    "thinking",
    "speaking",
    "idle",
    "offline",
    "error",
    "sleepy",
    "happy",
}

STATE_TO_MOOD = {
    "idle": "IDLE",
    "listening": "LISTENING",
    "thinking": "THINKING",
    "speaking": "SPEAKING",
    "happy": "HAPPY",
    "error": "ERROR",
    "sleepy": "SLEEPY",
    "offline": "IDLE",
}

VALID_MOODS = {"IDLE", "LISTENING", "THINKING", "SPEAKING", "HAPPY", "ERROR", "SLEEPY"}


class TextToSpeechRequest(BaseModel):
    """Payload for synthesizing raw 16 kHz mono PCM speech from text."""

    text: str = Field(..., min_length=1, max_length=2000)
    voice: Optional[str] = Field(default=None, max_length=64)
    model: Optional[str] = Field(default=None, max_length=64)
    emotion: Optional[str] = Field(default=None, max_length=32)
    instructions: Optional[str] = Field(default=None, max_length=500)


class RobotStatusUpdateRequest(BaseModel):
    """Payload sent by ESP32-C3 to report hardware state and telemetry."""

    device_id: str = Field(..., min_length=1, max_length=128)
    state: Literal[
        "listening",
        "thinking",
        "speaking",
        "idle",
        "offline",
        "error",
        "sleepy",
        "happy",
    ]
    mood: Optional[str] = Field(default=None, max_length=32)
    wifi_rssi: Optional[int] = Field(default=None, ge=-120, le=0)
    ip_address: Optional[str] = Field(default=None, max_length=64)
    sample_rate: Optional[int] = Field(default=None, ge=8000, le=48000)
    mic_status: Optional[str] = Field(default=None, max_length=64)
    speaker_status: Optional[str] = Field(default=None, max_length=64)
    firmware_version: Optional[str] = Field(default=None, max_length=64)


@dataclass(frozen=True)
class VoicePipelineResult:
    """Complete output from STT -> LLM -> TTS -> PCM conversion."""

    session_id: str
    device_id: str
    transcript: str
    answer: str
    mood: str
    emotion: str
    pcm_bytes: bytes
    processing_ms: int
    stt_ms: int
    llm_ms: int
    tts_ms: int
    search_queries: list[str]


def _encode_header_text(value: str, max_chars: int = 512) -> str:
    """Percent-encode UTF-8 text so HTTP headers stay ASCII-safe for English & Malayalam."""
    trimmed = " ".join(value.split())[:max_chars]
    return quote(trimmed, safe=" ")


def _persist_voice_turn_background(
    session_id: str,
    device_id: str,
    user_text: str,
    assistant_text: str,
    source: str,
    mood: str,
    processing_ms: int,
    stt_ms: int,
    llm_ms: int,
    tts_ms: int,
    language: Optional[str] = None,
) -> None:
    """Persist voice turn and update robot status after response dispatch."""
    factory = get_session_factory()
    bg_db = factory()
    try:
        record_conversation_turn(
            db=bg_db,
            session_id=session_id,
            device_id=device_id,
            user_text=user_text,
            assistant_text=assistant_text,
            source=source,
            mood=mood,
            processing_ms=processing_ms,
            stt_ms=stt_ms,
            llm_ms=llm_ms,
            tts_ms=tts_ms,
            language=language,
        )
        if source == "voice":
            upsert_device_status(
                bg_db,
                device_id=device_id,
                state="speaking",
                mood=mood,
                sample_rate=16000,
                mic_status="active",
                speaker_status="active",
                mark_interaction=True,
            )
    finally:
        bg_db.close()


def _run_voice_network_pipeline(
    audio_bytes: bytes,
    filename: str,
    session_id: str,
    device_id: str,
    runtime_cfg: EffectiveRuntimeConfig,
    history: list[Message],
    language: Optional[str] = None,
    voice_override: Optional[str] = None,
) -> VoicePipelineResult:
    """Pure network/audio stage (safe to run off the asyncio event loop in a worker thread)."""
    pipeline_start = time.perf_counter()

    transcript_text: Optional[str] = None
    stt_ms = 0
    chat_res = None

    # Fast path: single multimodal Gemini call for STT + contextual response together
    if runtime_cfg.provider == "gemini" and runtime_cfg.stt_model.startswith("gemini-"):
        single = generate_voice_reply_single_pass(
            audio_bytes=audio_bytes,
            history=history,
            model=runtime_cfg.chat_model,
            max_answer_words=runtime_cfg.max_answer_words,
            language=language,
        )
        if single is not None:
            transcript_text, chat_res = single

    if chat_res is None or not transcript_text:
        stt_res = transcribe_wav_audio(
            audio_bytes=audio_bytes,
            model=runtime_cfg.stt_model,
            filename=filename,
            language=language,
            provider=runtime_cfg.provider,
        )
        transcript_text = stt_res.text
        stt_ms = stt_res.latency_ms
        chat_res = generate_ai_reply(
            user_message=transcript_text,
            history=history,
            model=runtime_cfg.chat_model,
            max_answer_words=min(runtime_cfg.max_answer_words, 35),
            provider=runtime_cfg.provider,
        )

    selected_voice = (voice_override or runtime_cfg.tts_voice).strip()
    tts_res = synthesize_speech_pcm(
        text=chat_res.reply_text,
        model=runtime_cfg.tts_model,
        voice=selected_voice,
        instructions=runtime_cfg.tts_instructions,
        provider=runtime_cfg.provider,
        emotion=chat_res.emotion,
    )

    total_ms = int((time.perf_counter() - pipeline_start) * 1000)
    return VoicePipelineResult(
        session_id=session_id,
        device_id=device_id,
        transcript=transcript_text,
        answer=chat_res.reply_text,
        mood=chat_res.mood,
        emotion=chat_res.emotion,
        pcm_bytes=tts_res.pcm_bytes,
        processing_ms=total_ms,
        stt_ms=stt_ms,
        llm_ms=chat_res.latency_ms,
        tts_ms=tts_res.latency_ms,
        search_queries=chat_res.search_queries,
    )


async def _execute_voice_pipeline_async(
    db: Session,
    audio_bytes: bytes,
    filename: str,
    session_id: str,
    device_id: str,
    source: str,
    background_tasks: BackgroundTasks,
    language: Optional[str] = None,
    voice_override: Optional[str] = None,
) -> VoicePipelineResult:
    """Validate WAV, run STT+LLM+TTS off the event loop, and persist DB updates in background."""
    validate_wav_audio(audio_bytes)
    runtime_cfg = get_effective_config(db)
    history = get_recent_history(
        db,
        session_id=session_id,
        memory_window=runtime_cfg.memory_window,
    )

    try:
        result = await run_in_threadpool(
            _run_voice_network_pipeline,
            audio_bytes,
            filename,
            session_id,
            device_id,
            runtime_cfg,
            history,
            language,
            voice_override,
        )
    except HTTPException:
        if source == "voice":
            upsert_device_status(db, device_id=device_id, state="error", mood="ERROR")
        raise
    except Exception as exc:
        if source == "voice":
            upsert_device_status(db, device_id=device_id, state="error", mood="ERROR")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Voice processing pipeline error: {exc}",
        ) from exc

    background_tasks.add_task(
        _persist_voice_turn_background,
        session_id=result.session_id,
        device_id=result.device_id,
        user_text=result.transcript,
        assistant_text=result.answer,
        source=source,
        mood=result.mood,
        processing_ms=result.processing_ms,
        stt_ms=result.stt_ms,
        llm_ms=result.llm_ms,
        tts_ms=result.tts_ms,
        language=language,
    )
    return result


@router.post("/robot/ask")
async def robot_ask(
    background_tasks: BackgroundTasks,
    audio: UploadFile = File(...),
    session_id: str = Form(...),
    device_id: str = Form(...),
    _token: str = Depends(require_device_auth),
    _rate: None = Depends(apply_rate_limit),
    db: Session = Depends(get_db),
) -> Response:
    """Accept WAV audio from ESP32-C3 and return headerless 16 kHz mono s16le raw PCM."""
    cleaned_session = session_id.strip() or f"esp32-{uuid.uuid4().hex[:12]}"
    cleaned_device = device_id.strip() or "ultron-esp32-01"
    audio_bytes = await audio.read()

    result = await _execute_voice_pipeline_async(
        db=db,
        audio_bytes=audio_bytes,
        filename=audio.filename or "robot_audio.wav",
        session_id=cleaned_session,
        device_id=cleaned_device,
        source="voice",
        background_tasks=background_tasks,
    )

    headers = {
        "Content-Length": str(len(result.pcm_bytes)),
        "X-Session-Id": result.session_id,
        "X-Device-Id": result.device_id,
        "X-Robot-State": "speaking",
        "X-Robot-Mood": result.mood,
        "X-Robot-Emotion": result.emotion,
        "X-Processing-Ms": str(result.processing_ms),
        "X-Audio-Format": "pcm_s16le;rate=16000;channels=1",
        "X-Transcript": _encode_header_text(result.transcript),
        "X-Answer": _encode_header_text(result.answer),
    }

    return Response(
        content=result.pcm_bytes,
        media_type="application/octet-stream",
        headers=headers,
        status_code=status.HTTP_200_OK,
    )


@router.post("/robot/text-to-speech")
def robot_text_to_speech(
    payload: TextToSpeechRequest,
    _dash: None = Depends(require_dashboard_auth),
    _rate: None = Depends(apply_rate_limit),
    db: Session = Depends(get_db),
) -> Response:
    """Convert text to raw 16 kHz mono signed 16-bit little-endian PCM audio."""
    runtime_cfg = get_effective_config(db)
    tts_res = synthesize_speech_pcm(
        text=payload.text,
        model=payload.model or runtime_cfg.tts_model,
        voice=payload.voice or runtime_cfg.tts_voice,
        instructions=payload.instructions or runtime_cfg.tts_instructions,
        provider=runtime_cfg.provider,
        emotion=payload.emotion,
    )

    headers = {
        "Content-Length": str(len(tts_res.pcm_bytes)),
        "X-Sample-Rate": "16000",
        "X-Channels": "1",
        "X-Bit-Depth": "16",
        "X-Audio-Format": "pcm_s16le;rate=16000;channels=1",
        "X-TTS-Model": tts_res.model,
        "X-TTS-Voice": tts_res.voice,
        "X-TTS-Emotion": tts_res.emotion,
        "X-Processing-Ms": str(tts_res.latency_ms),
    }
    return Response(
        content=tts_res.pcm_bytes,
        media_type="application/octet-stream",
        headers=headers,
        status_code=status.HTTP_200_OK,
    )


@router.post("/robot/status-update")
def robot_status_update(
    payload: RobotStatusUpdateRequest,
    _token: str = Depends(require_device_auth),
    _rate: None = Depends(apply_rate_limit),
    db: Session = Depends(get_db),
) -> dict:
    """Authenticated endpoint for ESP32-C3 to report its state, mood, and hardware telemetry."""
    state_lower = payload.state.lower().strip()
    if state_lower not in VALID_ROBOT_STATES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported state '{payload.state}'.",
        )

    mood_value = (payload.mood or STATE_TO_MOOD.get(state_lower, "IDLE")).upper().strip()
    if mood_value not in VALID_MOODS:
        mood_value = STATE_TO_MOOD.get(state_lower, "IDLE")

    device = upsert_device_status(
        db=db,
        device_id=payload.device_id,
        state=state_lower,
        mood=mood_value,
        wifi_rssi=payload.wifi_rssi,
        ip_address=payload.ip_address,
        sample_rate=payload.sample_rate,
        mic_status=payload.mic_status,
        speaker_status=payload.speaker_status,
        firmware_version=payload.firmware_version,
    )

    return {
        "ok": True,
        "device_id": device.device_id,
        "state": device.state,
        "mood": device.mood,
        "last_heartbeat": device.last_heartbeat.isoformat() if device.last_heartbeat else None,
    }


@router.get("/robot/status")
def get_robot_status(
    device_id: Optional[str] = Query(default=None),
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Return latest robot connection state, hardware status, and aggregate server metrics."""
    settings = get_settings()

    if device_id:
        device = db.query(DeviceStatus).filter(DeviceStatus.device_id == device_id).first()
    else:
        device = db.query(DeviceStatus).order_by(DeviceStatus.updated_at.desc()).first()

    total_questions = db.query(func.count(Message.id)).filter(Message.role == "user").scalar() or 0
    total_conversations = db.query(func.count(ConversationSession.id)).scalar() or 0
    avg_processing = (
        db.query(func.avg(Message.processing_ms))
        .filter(Message.role == "assistant", Message.processing_ms.isnot(None))
        .scalar()
    )
    latest_assistant = (
        db.query(Message)
        .filter(Message.role == "assistant")
        .order_by(Message.created_at.desc(), Message.id.desc())
        .first()
    )

    online = False
    resolved_state = "offline"
    resolved_mood = "IDLE"
    last_heartbeat_iso = None
    last_interaction_iso = None

    if device and device.last_heartbeat:
        hb = device.last_heartbeat
        if hb.tzinfo is None:
            hb = hb.replace(tzinfo=timezone.utc)
        age_seconds = (datetime.now(timezone.utc) - hb).total_seconds()
        online = age_seconds <= settings.robot_heartbeat_ttl_seconds and device.state != "offline"
        resolved_state = device.state if online else "offline"
        resolved_mood = device.mood if online else "IDLE"
        last_heartbeat_iso = hb.isoformat()

    if device and device.last_interaction:
        li = device.last_interaction
        if li.tzinfo is None:
            li = li.replace(tzinfo=timezone.utc)
        last_interaction_iso = li.isoformat()
    elif latest_assistant:
        ca = latest_assistant.created_at
        if ca.tzinfo is None:
            ca = ca.replace(tzinfo=timezone.utc)
        last_interaction_iso = ca.isoformat()

    return {
        "server_status": "online",
        "ai_configured": settings.ai_configured,
        "uptime_seconds": get_uptime_seconds(),
        "robot": {
            "online": online,
            "device_id": device.device_id if device else (device_id or "ultron-esp32-01"),
            "state": resolved_state,
            "mood": resolved_mood,
            "last_heartbeat": last_heartbeat_iso,
            "last_interaction": last_interaction_iso,
            "wifi_rssi": device.wifi_rssi if device else None,
            "ip_address": device.ip_address if device else None,
            "sample_rate": device.sample_rate if device else 16000,
            "mic_status": device.mic_status if device else "unreported",
            "speaker_status": device.speaker_status if device else "unreported",
            "firmware_version": device.firmware_version if device else None,
        },
        "metrics": {
            "total_questions": int(total_questions),
            "total_conversations": int(total_conversations),
            "avg_processing_ms": round(float(avg_processing), 1) if avg_processing is not None else None,
            "last_processing_ms": latest_assistant.processing_ms if latest_assistant else None,
        },
    }


@router.post("/voice-lab/transcribe")
async def voice_lab_transcribe(
    audio: UploadFile = File(...),
    language: Optional[str] = Form(default=None),
    _dash: None = Depends(require_dashboard_auth),
    _rate: None = Depends(apply_rate_limit),
    db: Session = Depends(get_db),
) -> dict:
    """Dashboard Voice Lab endpoint to test WAV speech-to-text recognition."""
    audio_bytes = await audio.read()
    meta = validate_wav_audio(audio_bytes)
    runtime_cfg = get_effective_config(db)
    res = await run_in_threadpool(
        transcribe_wav_audio,
        audio_bytes,
        runtime_cfg.stt_model,
        audio.filename or "voice_lab.wav",
        language,
        runtime_cfg.provider,
    )
    return {
        "transcript": res.text,
        "model": res.model,
        "processing_ms": res.latency_ms,
        "audio": {
            "sample_rate": meta.sample_rate,
            "channels": meta.channels,
            "duration_seconds": meta.duration_seconds,
        },
    }


@router.post("/voice-lab/ask")
async def voice_lab_ask(
    background_tasks: BackgroundTasks,
    audio: UploadFile = File(...),
    session_id: Optional[str] = Form(default=None),
    voice: Optional[str] = Form(default=None),
    language: Optional[str] = Form(default=None),
    _dash: None = Depends(require_dashboard_auth),
    _rate: None = Depends(apply_rate_limit),
    db: Session = Depends(get_db),
) -> dict:
    """Run full STT -> LLM -> TTS -> PCM pipeline from the web dashboard without exposing device tokens."""
    audio_bytes = await audio.read()
    resolved_session = (session_id or "").strip() or f"web-{uuid.uuid4().hex[:12]}"

    result = await _execute_voice_pipeline_async(
        db=db,
        audio_bytes=audio_bytes,
        filename=audio.filename or "browser_voice.wav",
        session_id=resolved_session,
        device_id="web-dashboard",
        source="voice_lab",
        background_tasks=background_tasks,
        language=language,
        voice_override=voice,
    )

    return {
        "session_id": result.session_id,
        "transcript": result.transcript,
        "answer": result.answer,
        "mood": result.mood,
        "emotion": result.emotion,
        "search_queries": result.search_queries,
        "processing_ms": result.processing_ms,
        "stt_ms": result.stt_ms,
        "llm_ms": result.llm_ms,
        "tts_ms": result.tts_ms,
        "audio_format": {
            "encoding": "pcm_s16le",
            "sample_rate": 16000,
            "channels": 1,
            "bit_depth": 16,
        },
        "pcm_base64": base64.b64encode(result.pcm_bytes).decode("ascii"),
    }


@router.get("/robot/events")
async def robot_events_stream(
    request: Request,
    _dash: None = Depends(require_dashboard_auth),
) -> StreamingResponse:
    """Server-Sent Events stream pushing instant robot state and conversation updates."""
    loop = asyncio.get_running_loop()
    queue = realtime_bus.subscribe(loop)

    async def event_generator():
        try:
            yield f"data: {json.dumps({'type': 'connected'})}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    payload = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"data: {payload}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            realtime_bus.unsubscribe(loop, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/dashboard/bootstrap")
def dashboard_bootstrap(
    device_id: Optional[str] = Query(default=None),
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Return health, robot status, analytics, and settings in a single low-latency request."""
    return {
        "health": health_check(db=db),
        "robot_status": get_robot_status(device_id=device_id, db=db),
        "analytics": get_analytics(db=db),
        "settings": get_runtime_settings(db=db),
    }
