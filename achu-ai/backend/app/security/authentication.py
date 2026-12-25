"""Device authentication, optional dashboard protection, and sliding-window rate limiting."""

from __future__ import annotations

import hashlib
import hmac
import re
import threading
import time
from collections import defaultdict, deque
from typing import Deque, Dict, Optional

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.database import get_db
from app.database.models import AppSetting


def hash_token(raw_token: str) -> str:
    """Hash a token using SHA-256 for safe persistence."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def mask_token(raw_token: str) -> str:
    """Return a masked token preview showing at most the last 4 characters."""
    cleaned = raw_token.strip()
    if not cleaned:
        return ""
    if len(cleaned) <= 4:
        return "••••"
    return f"••••{cleaned[-4:]}"


_KEY_PATTERN_RE = re.compile(
    r"(?:sk-[A-Za-z0-9_-]{12,}|sk_[A-Za-z0-9]{12,}|AIza[A-Za-z0-9_-]{20,}|AQ\.[A-Za-z0-9_-]{20,}|github_pat_[A-Za-z0-9_]{20,})"
)


def redact_secrets(text: str) -> str:
    """Scrub any configured backend secrets or key-like tokens from error messages and logs."""
    if not text:
        return text
    settings = get_settings()
    scrubbed = str(text)
    secrets_to_scrub = [
        settings.openai_api_key,
        settings.gemini_api_key,
        settings.elevenlabs_api_key,
        settings.elevenlabs_api_keys,
        *settings.elevenlabs_api_key_list,
        settings.serper_api_key,
        settings.device_auth_token,
        settings.dashboard_access_token,
    ]
    for secret in secrets_to_scrub:
        val = (secret or "").strip()
        if val and len(val) >= 6:
            scrubbed = scrubbed.replace(val, "[REDACTED]")
    return _KEY_PATTERN_RE.sub("[REDACTED]", scrubbed)


def _extract_bearer(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def verify_device_token_value(token: Optional[str], db: Session) -> bool:
    """Validate a candidate device token against DB override hash or environment config."""
    if not token or not token.strip():
        return False

    candidate = token.strip()
    db_hash_row = db.get(AppSetting, "device_token_hash")
    if db_hash_row and db_hash_row.value:
        return hmac.compare_digest(hash_token(candidate), db_hash_row.value)

    settings = get_settings()
    expected = settings.device_auth_token.strip()
    if not expected:
        return False
    return hmac.compare_digest(candidate, expected)


def require_device_auth(
    request: Request,
    x_device_token: Optional[str] = Header(default=None, alias="X-Device-Token"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    db: Session = Depends(get_db),
) -> str:
    """FastAPI dependency that authenticates ESP32 device requests."""
    settings = get_settings()
    db_hash_row = db.get(AppSetting, "device_token_hash")
    if not settings.device_auth_token.strip() and not (db_hash_row and db_hash_row.value):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Device authentication token is not configured on the server.",
        )

    token = x_device_token or _extract_bearer(authorization)
    if not verify_device_token_value(token, db):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing device authentication token.",
        )
    return token or ""


def require_dashboard_auth(
    x_dashboard_token: Optional[str] = Header(default=None, alias="X-Dashboard-Token"),
) -> None:
    """Enforce optional dashboard access token when DASHBOARD_ACCESS_TOKEN is configured."""
    settings = get_settings()
    expected = settings.dashboard_access_token.strip()
    if not expected:
        return
    if not x_dashboard_token or not hmac.compare_digest(x_dashboard_token.strip(), expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing dashboard access token.",
        )


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self) -> None:
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, max_requests: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Please wait before sending more requests.",
                )
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


rate_limiter = SlidingWindowRateLimiter()


def apply_rate_limit(request: Request) -> None:
    """FastAPI dependency enforcing basic per-IP rate limiting."""
    settings = get_settings()
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check(
        key=f"ip:{client_ip}",
        max_requests=settings.rate_limit_requests,
        window_seconds=settings.rate_limit_window_seconds,
    )
