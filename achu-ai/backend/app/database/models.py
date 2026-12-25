"""Persistent database models for conversations, robot devices, metrics, and runtime settings."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.database import Base


def utcnow() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


class ConversationSession(Base):
    """Persistent conversation session scoped to a robot device or web client."""

    __tablename__ = "conversation_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(128), unique=True, index=True, nullable=False)
    device_id: Mapped[str] = mapped_column(String(128), index=True, default="ultron-esp32-01")
    title: Mapped[str] = mapped_column(String(200), default="New Conversation")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    messages: Mapped[list["Message"]] = relationship(
        "Message",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="Message.created_at.asc(), Message.id.asc()",
    )


class Message(Base):
    """Single user or assistant turn inside a conversation session."""

    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(
        String(128),
        ForeignKey("conversation_sessions.session_id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    role: Mapped[str] = mapped_column(String(32), nullable=False)  # "user" | "assistant"
    content: Mapped[str] = mapped_column(Text, nullable=False)
    source: Mapped[str] = mapped_column(String(32), default="text")  # "voice" | "text" | "voice_lab"
    language: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    mood: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    processing_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    stt_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    llm_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    tts_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    session: Mapped[ConversationSession] = relationship("ConversationSession", back_populates="messages")


class DeviceStatus(Base):
    """Latest telemetry, heartbeat, and operating state reported by an ESP32 robot."""

    __tablename__ = "device_statuses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(String(128), unique=True, index=True, nullable=False)
    state: Mapped[str] = mapped_column(String(32), default="offline", nullable=False)
    mood: Mapped[str] = mapped_column(String(32), default="IDLE", nullable=False)
    face: Mapped[str] = mapped_column(String(32), default="neutral", nullable=False)
    extra: Mapped[str] = mapped_column(String(32), default="none", nullable=False)
    dance: Mapped[str] = mapped_column(String(32), default="stop", nullable=False)
    eye_color: Mapped[str] = mapped_column(String(32), default="#6EE7B7", nullable=False)
    wifi_rssi: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    sample_rate: Mapped[int] = mapped_column(Integer, default=16000, nullable=False)
    mic_status: Mapped[str] = mapped_column(String(64), default="unknown", nullable=False)
    speaker_status: Mapped[str] = mapped_column(String(64), default="unknown", nullable=False)
    firmware_version: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    mcu_board: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    display_model: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    last_heartbeat: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_interaction: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class RobotCommand(Base):
    """Queued remote deskbot commands (face, extra, dance, say) polled by the ESP32-S3."""

    __tablename__ = "robot_commands"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    command_type: Mapped[str] = mapped_column(String(32), nullable=False)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    extra: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="pending", index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    dispatched_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class AppSetting(Base):
    """Non-secret runtime configuration overrides editable via the Settings UI."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
