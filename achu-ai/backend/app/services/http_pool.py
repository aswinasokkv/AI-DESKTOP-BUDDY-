"""Shared persistent HTTPX connection pool for low-latency external API calls."""

from __future__ import annotations

import httpx

_shared_client: httpx.Client | None = None


def get_http_client() -> httpx.Client:
    """Return a reusable keep-alive HTTPX client to avoid per-request TLS handshakes."""
    global _shared_client
    if _shared_client is None or _shared_client.is_closed:
        _shared_client = httpx.Client(
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            timeout=httpx.Timeout(45.0, connect=10.0),
        )
    return _shared_client


def close_http_client() -> None:
    """Close shared HTTPX client cleanly on application shutdown."""
    global _shared_client
    if _shared_client is not None and not _shared_client.is_closed:
        _shared_client.close()
    _shared_client = None
