"""Conversation history CRUD and real telemetry analytics endpoints."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.database.models import ConversationSession, Message
from app.security.authentication import require_dashboard_auth

router = APIRouter(prefix="/api", tags=["conversations"])


def _serialize_session_summary(session_obj: ConversationSession, db: Session) -> dict:
    msg_count = (
        db.query(func.count(Message.id))
        .filter(Message.session_id == session_obj.session_id)
        .scalar()
        or 0
    )
    last_msg = (
        db.query(Message)
        .filter(Message.session_id == session_obj.session_id)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .first()
    )
    return {
        "id": session_obj.id,
        "session_id": session_obj.session_id,
        "device_id": session_obj.device_id,
        "title": session_obj.title,
        "message_count": int(msg_count),
        "last_message": last_msg.content[:140] if last_msg else "",
        "last_role": last_msg.role if last_msg else None,
        "created_at": session_obj.created_at.isoformat() if session_obj.created_at else None,
        "updated_at": session_obj.updated_at.isoformat() if session_obj.updated_at else None,
    }


@router.get("/conversations")
def list_conversations(
    search: Optional[str] = Query(default=None, max_length=200),
    device_id: Optional[str] = Query(default=None, max_length=128),
    limit: int = Query(default=30, ge=1, le=200),
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Return recent conversation sessions with optional text search and device filtering."""
    query = db.query(ConversationSession)

    if device_id and device_id.strip():
        query = query.filter(ConversationSession.device_id == device_id.strip())

    if search and search.strip():
        term = f"%{search.strip()}%"
        matching_session_ids = (
            db.query(Message.session_id)
            .filter(Message.content.ilike(term))
            .distinct()
        )
        query = query.filter(
            (ConversationSession.title.ilike(term))
            | (ConversationSession.session_id.ilike(term))
            | (ConversationSession.session_id.in_(matching_session_ids))
        )

    sessions = (
        query.order_by(ConversationSession.updated_at.desc(), ConversationSession.id.desc())
        .limit(limit)
        .all()
    )

    return {
        "conversations": [_serialize_session_summary(s, db) for s in sessions],
        "count": len(sessions),
    }


@router.get("/conversations/{session_id}")
def get_conversation(
    session_id: str,
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Return all messages belonging to a specific conversation session."""
    session_obj = (
        db.query(ConversationSession)
        .filter(ConversationSession.session_id == session_id)
        .first()
    )
    if session_obj is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation session '{session_id}' was not found.",
        )

    messages = (
        db.query(Message)
        .filter(Message.session_id == session_id)
        .order_by(Message.created_at.asc(), Message.id.asc())
        .all()
    )

    return {
        "id": session_obj.id,
        "session_id": session_obj.session_id,
        "device_id": session_obj.device_id,
        "title": session_obj.title,
        "created_at": session_obj.created_at.isoformat() if session_obj.created_at else None,
        "updated_at": session_obj.updated_at.isoformat() if session_obj.updated_at else None,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "source": m.source,
                "language": m.language,
                "mood": m.mood,
                "processing_ms": m.processing_ms,
                "stt_ms": m.stt_ms,
                "llm_ms": m.llm_ms,
                "tts_ms": m.tts_ms,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in messages
        ],
    }


@router.delete("/conversations/{session_id}")
def delete_conversation(
    session_id: str,
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Delete a conversation session and cascade-remove all its messages."""
    session_obj = (
        db.query(ConversationSession)
        .filter(ConversationSession.session_id == session_id)
        .first()
    )
    if session_obj is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation session '{session_id}' was not found.",
        )

    db.delete(session_obj)
    db.commit()
    return {"deleted": True, "session_id": session_id}


@router.get("/analytics")
def get_analytics(
    _dash: None = Depends(require_dashboard_auth),
    db: Session = Depends(get_db),
) -> dict:
    """Return real usage and latency analytics derived from persisted database records."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=6)

    assistant_msgs = (
        db.query(Message)
        .filter(Message.role == "assistant")
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(100)
        .all()
    )

    latency_history = [
        {
            "id": m.id,
            "label": m.created_at.strftime("%H:%M") if m.created_at else f"#{m.id}",
            "total_ms": m.processing_ms or 0,
            "stt_ms": m.stt_ms or 0,
            "llm_ms": m.llm_ms or 0,
            "tts_ms": m.tts_ms or 0,
            "source": m.source,
        }
        for m in reversed(assistant_msgs[:20])
    ]

    daily_counts: dict[str, dict[str, int]] = defaultdict(lambda: {"voice": 0, "text": 0})
    for offset in range(7):
        day_str = (cutoff + timedelta(days=offset)).strftime("%b %d")
        _ = daily_counts[day_str]

    recent_user_msgs = (
        db.query(Message)
        .filter(Message.role == "user", Message.created_at >= cutoff)
        .all()
    )
    for m in recent_user_msgs:
        ts = m.created_at
        if ts:
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=timezone.utc)
            key = ts.strftime("%b %d")
            if key in daily_counts:
                bucket = "voice" if m.source in ("voice", "voice_lab") else "text"
                daily_counts[key][bucket] += 1

    activity_series = [
        {"date": day, "voice": counts["voice"], "text": counts["text"]}
        for day, counts in daily_counts.items()
    ]

    return {
        "latency_history": latency_history,
        "activity_series": activity_series,
    }
