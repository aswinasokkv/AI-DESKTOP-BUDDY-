"""Shared persistence helpers for conversation sessions, messages, and device telemetry."""

from __future__ import annotations

from typing import List, Optional

from sqlalchemy.orm import Session

from app.database.models import ConversationSession, DeviceStatus, Message, utcnow
from app.services.realtime_bus import realtime_bus


def get_or_create_session(
    db: Session,
    session_id: str,
    device_id: str = "ultron-esp32-01",
    first_message_preview: Optional[str] = None,
) -> ConversationSession:
    """Fetch an existing session or initialize a new persistent session."""
    cleaned_session = session_id.strip()
    session_obj = (
        db.query(ConversationSession)
        .filter(ConversationSession.session_id == cleaned_session)
        .first()
    )
    if session_obj is None:
        title = "New Conversation"
        if first_message_preview:
            preview = " ".join(first_message_preview.strip().split())
            if preview:
                title = preview[:64] + ("..." if len(preview) > 64 else "")
        session_obj = ConversationSession(
            session_id=cleaned_session,
            device_id=device_id.strip() or "ultron-esp32-01",
            title=title,
        )
        db.add(session_obj)
        db.flush()
    else:
        if session_obj.title == "New Conversation" and first_message_preview:
            preview = " ".join(first_message_preview.strip().split())
            if preview:
                session_obj.title = preview[:64] + ("..." if len(preview) > 64 else "")
        session_obj.updated_at = utcnow()
    return session_obj


def get_recent_history(db: Session, session_id: str, memory_window: int) -> List[Message]:
    """Return the most recent N messages in chronological order for context."""
    if memory_window <= 0:
        return []
    rows = (
        db.query(Message)
        .filter(Message.session_id == session_id)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(memory_window)
        .all()
    )
    rows.reverse()
    return rows


def record_conversation_turn(
    db: Session,
    session_id: str,
    device_id: str,
    user_text: str,
    assistant_text: str,
    source: str,
    mood: str,
    processing_ms: int,
    stt_ms: Optional[int] = None,
    llm_ms: Optional[int] = None,
    tts_ms: Optional[int] = None,
    language: Optional[str] = None,
) -> ConversationSession:
    """Persist user and assistant messages for a single conversation turn."""
    session_obj = get_or_create_session(
        db,
        session_id=session_id,
        device_id=device_id,
        first_message_preview=user_text,
    )
    user_msg = Message(
        session_id=session_obj.session_id,
        role="user",
        content=user_text,
        source=source,
        language=language,
    )
    assistant_msg = Message(
        session_id=session_obj.session_id,
        role="assistant",
        content=assistant_text,
        source=source,
        language=language,
        mood=mood,
        processing_ms=processing_ms,
        stt_ms=stt_ms,
        llm_ms=llm_ms,
        tts_ms=tts_ms,
    )
    db.add(user_msg)
    db.add(assistant_msg)
    session_obj.updated_at = utcnow()
    db.commit()
    db.refresh(session_obj)
    realtime_bus.publish(
        "conversation_turn",
        {
            "session_id": session_obj.session_id,
            "device_id": session_obj.device_id,
            "mood": mood,
            "processing_ms": processing_ms,
        },
    )
    return session_obj


def upsert_device_status(
    db: Session,
    device_id: str,
    state: str,
    mood: Optional[str] = None,
    wifi_rssi: Optional[int] = None,
    ip_address: Optional[str] = None,
    sample_rate: Optional[int] = None,
    mic_status: Optional[str] = None,
    speaker_status: Optional[str] = None,
    firmware_version: Optional[str] = None,
    mark_interaction: bool = False,
) -> DeviceStatus:
    """Create or update telemetry for the specified robot device_id."""
    cleaned_id = device_id.strip() or "ultron-esp32-01"
    device = (
        db.query(DeviceStatus)
        .filter(DeviceStatus.device_id == cleaned_id)
        .first()
    )
    now = utcnow()
    if device is None:
        device = DeviceStatus(
            device_id=cleaned_id,
            state=state,
            mood=mood or state.upper(),
            sample_rate=sample_rate or 16000,
            mic_status=mic_status or "ready",
            speaker_status=speaker_status or "ready",
            last_heartbeat=now,
        )
        db.add(device)
    else:
        device.state = state
        if mood:
            device.mood = mood
        device.last_heartbeat = now

    if wifi_rssi is not None:
        device.wifi_rssi = wifi_rssi
    if ip_address is not None:
        device.ip_address = ip_address
    if sample_rate is not None:
        device.sample_rate = sample_rate
    if mic_status is not None:
        device.mic_status = mic_status
    if speaker_status is not None:
        device.speaker_status = speaker_status
    if firmware_version is not None:
        device.firmware_version = firmware_version
    if mark_interaction:
        device.last_interaction = now

    device.updated_at = now
    db.commit()
    db.refresh(device)
    realtime_bus.publish(
        "robot_status",
        {
            "device_id": device.device_id,
            "state": device.state,
            "mood": device.mood,
            "wifi_rssi": device.wifi_rssi,
            "last_heartbeat": device.last_heartbeat.isoformat() if device.last_heartbeat else None,
        },
    )
    return device
