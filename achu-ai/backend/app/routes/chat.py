"""Text chat endpoint using OpenAI Responses API and persistent conversation sessions."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database.database import get_db, get_session_factory
from app.security.authentication import apply_rate_limit, require_dashboard_auth
from app.services.ai_chat import ChatResult, generate_ai_reply, stream_ai_reply
from app.services.conversation_store import get_recent_history, record_conversation_turn
from app.services.runtime_config import get_effective_config

router = APIRouter(prefix="/api", tags=["chat"])


class ChatRequest(BaseModel):
    """JSON body for POST /api/chat."""

    session_id: Optional[str] = Field(default=None, max_length=128)
    message: str = Field(..., min_length=1, max_length=4000)
    device_id: Optional[str] = Field(default="web-dashboard", max_length=128)


@router.post("/chat")
def chat_endpoint(
    payload: ChatRequest,
    _dash: None = Depends(require_dashboard_auth),
    _rate: None = Depends(apply_rate_limit),
    db: Session = Depends(get_db),
) -> dict:
    """Process a text prompt with persistent conversation context and return the AI answer."""
    cleaned_message = payload.message.strip()
    if not cleaned_message:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message cannot be empty.",
        )

    session_id = (payload.session_id or "").strip() or f"chat-{uuid.uuid4().hex[:12]}"
    device_id = (payload.device_id or "web-dashboard").strip() or "web-dashboard"

    runtime_cfg = get_effective_config(db)
    history = get_recent_history(db, session_id=session_id, memory_window=runtime_cfg.memory_window)

    chat_res = generate_ai_reply(
        user_message=cleaned_message,
        history=history,
        model=runtime_cfg.chat_model,
        max_answer_words=runtime_cfg.max_answer_words,
        provider=runtime_cfg.provider,
    )

    session_obj = record_conversation_turn(
        db=db,
        session_id=session_id,
        device_id=device_id,
        user_text=cleaned_message,
        assistant_text=chat_res.reply_text,
        source="text",
        mood=chat_res.mood,
        processing_ms=chat_res.latency_ms,
        llm_ms=chat_res.latency_ms,
    )

    return {
        "conversation_id": session_obj.id,
        "session_id": session_obj.session_id,
        "message": cleaned_message,
        "response": chat_res.reply_text,
        "mood": chat_res.mood,
        "emotion": chat_res.emotion,
        "model": chat_res.model,
        "search_queries": chat_res.search_queries,
        "processing_ms": chat_res.latency_ms,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/chat/stream")
def chat_stream_endpoint(
    payload: ChatRequest,
    _dash: None = Depends(require_dashboard_auth),
    _rate: None = Depends(apply_rate_limit),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Stream text chat response tokens over Server-Sent Events for fast first-token latency."""
    cleaned_message = payload.message.strip()
    if not cleaned_message:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message cannot be empty.",
        )

    session_id = (payload.session_id or "").strip() or f"chat-{uuid.uuid4().hex[:12]}"
    device_id = (payload.device_id or "web-dashboard").strip() or "web-dashboard"

    runtime_cfg = get_effective_config(db)
    history = get_recent_history(db, session_id=session_id, memory_window=runtime_cfg.memory_window)

    def event_stream():
        try:
            for event_type, value in stream_ai_reply(
                user_message=cleaned_message,
                history=history,
                model=runtime_cfg.chat_model,
                max_answer_words=runtime_cfg.max_answer_words,
                provider=runtime_cfg.provider,
            ):
                if event_type == "delta":
                    yield f"data: {json.dumps({'type': 'delta', 'text': value})}\n\n"
                elif event_type == "search":
                    yield f"data: {json.dumps({'type': 'search', 'query': value})}\n\n"
                elif event_type == "done" and isinstance(value, ChatResult):
                    factory = get_session_factory()
                    save_db = factory()
                    try:
                        session_obj = record_conversation_turn(
                            db=save_db,
                            session_id=session_id,
                            device_id=device_id,
                            user_text=cleaned_message,
                            assistant_text=value.reply_text,
                            source="text",
                            mood=value.mood,
                            processing_ms=value.latency_ms,
                            llm_ms=value.latency_ms,
                        )
                        convo_id = session_obj.id
                    finally:
                        save_db.close()

                    done_payload = {
                        "type": "done",
                        "conversation_id": convo_id,
                        "session_id": session_id,
                        "message": cleaned_message,
                        "response": value.reply_text,
                        "mood": value.mood,
                        "emotion": value.emotion,
                        "model": value.model,
                        "search_queries": value.search_queries,
                        "processing_ms": value.latency_ms,
                        "created_at": datetime.now(timezone.utc).isoformat(),
                    }
                    yield f"data: {json.dumps(done_payload)}\n\n"
        except HTTPException as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': exc.detail})}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)})}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
