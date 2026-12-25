"""SQLAlchemy engine and session management (SQLite default, PostgreSQL-ready)."""

from __future__ import annotations

from typing import Generator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    """Base ORM class for all database models."""


def _build_engine(database_url: str) -> Engine:
    is_sqlite = database_url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    engine = create_engine(
        database_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        future=True,
    )

    if is_sqlite:
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA synchronous=NORMAL;")
            cursor.close()

    return engine


_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


def get_engine() -> Engine:
    """Return singleton SQLAlchemy engine."""
    global _engine
    if _engine is None:
        settings = get_settings()
        _engine = _build_engine(settings.database_url)
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    """Return singleton sessionmaker bound to the active engine."""
    global _SessionLocal
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(
            bind=get_engine(),
            autocommit=False,
            autoflush=False,
            expire_on_commit=False,
        )
    return _SessionLocal


def reset_engine() -> None:
    """Dispose current engine and factory (used in tests when switching DATABASE_URL)."""
    global _engine, _SessionLocal
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _SessionLocal = None


def _ensure_device_status_columns(engine: Engine) -> None:
    """Safely add newly introduced Deskbot columns on existing SQLite/Postgres databases."""
    inspector = inspect(engine)
    if "device_statuses" not in inspector.get_table_names():
        return
    existing = {col["name"] for col in inspector.get_columns("device_statuses")}
    additions = [
        ("face", "VARCHAR(32) NOT NULL DEFAULT 'neutral'"),
        ("extra", "VARCHAR(32) NOT NULL DEFAULT 'none'"),
        ("dance", "VARCHAR(32) NOT NULL DEFAULT 'stop'"),
        ("eye_color", "VARCHAR(32) NOT NULL DEFAULT '#6EE7B7'"),
        ("mcu_board", "VARCHAR(64)"),
        ("display_model", "VARCHAR(64)"),
    ]
    missing = [(name, ddl) for name, ddl in additions if name not in existing]
    if not missing:
        return
    with engine.begin() as conn:
        for name, ddl in missing:
            conn.execute(text(f"ALTER TABLE device_statuses ADD COLUMN {name} {ddl}"))


def init_db() -> None:
    """Create all database tables if they do not exist and apply additive column migrations."""
    import app.database.models  # noqa: F401

    engine = get_engine()
    Base.metadata.create_all(bind=engine)
    _ensure_device_status_columns(engine)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a transactional database session."""
    factory = get_session_factory()
    db = factory()
    try:
        yield db
    finally:
        db.close()
