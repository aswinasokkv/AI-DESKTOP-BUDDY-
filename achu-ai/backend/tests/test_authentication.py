"""Security tests for device token auth, token rotation, rate limiting, and secret protection."""

from __future__ import annotations

import json

from app.security.authentication import rate_limiter
from tests.conftest import build_sine_wav_bytes


def test_robot_endpoints_reject_missing_or_invalid_device_token(client) -> None:
    resp_status = client.post(
        "/api/robot/status-update",
        json={"device_id": "ultron-esp32-01", "state": "idle"},
    )
    assert resp_status.status_code == 401

    resp_bad = client.post(
        "/api/robot/status-update",
        headers={"X-Device-Token": "wrong-token"},
        json={"device_id": "ultron-esp32-01", "state": "idle"},
    )
    assert resp_bad.status_code == 401

    wav = build_sine_wav_bytes(duration_seconds=0.2)
    resp_ask = client.post(
        "/api/robot/ask",
        files={"audio": ("test.wav", wav, "audio/wav")},
        data={"session_id": "s1", "device_id": "ultron-esp32-01"},
    )
    assert resp_ask.status_code == 401


def test_robot_status_update_accepts_valid_bearer_and_header_tokens(client) -> None:
    r1 = client.post(
        "/api/robot/status-update",
        headers={"X-Device-Token": "device-secret-token-abcdef"},
        json={"device_id": "ultron-esp32-01", "state": "listening", "wifi_rssi": -54},
    )
    assert r1.status_code == 200
    assert r1.json()["mood"] == "LISTENING"

    r2 = client.post(
        "/api/robot/status-update",
        headers={"Authorization": "Bearer device-secret-token-abcdef"},
        json={"device_id": "ultron-esp32-01", "state": "idle"},
    )
    assert r2.status_code == 200
    assert r2.json()["state"] == "idle"


def test_secrets_are_never_returned_by_api_endpoints(client) -> None:
    settings_resp = client.get("/api/settings")
    assert settings_resp.status_code == 200
    body_text = json.dumps(settings_resp.json())
    assert "sk-test-super-secret-key-9999" not in body_text
    assert "device-secret-token-abcdef" not in body_text
    assert settings_resp.json()["openai_configured"] is True
    assert settings_resp.json()["device_auth_configured"] is True
    assert settings_resp.json()["device_token_masked"] == "••••cdef"

    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    health_text = json.dumps(health_resp.json())
    assert "sk-test-super-secret-key-9999" not in health_text
    assert "device-secret-token-abcdef" not in health_text


def test_device_token_rotation_via_settings(client) -> None:
    update_resp = client.put(
        "/api/settings",
        json={"new_device_auth_token": "rotated-new-token-xyz987"},
    )
    assert update_resp.status_code == 200
    data = update_resp.json()
    assert data["device_token_masked"] == "••••z987"
    assert "rotated-new-token-xyz987" not in json.dumps(data)

    # Old token must fail
    old_resp = client.post(
        "/api/robot/status-update",
        headers={"X-Device-Token": "device-secret-token-abcdef"},
        json={"device_id": "ultron-esp32-01", "state": "idle"},
    )
    assert old_resp.status_code == 401

    # New token must succeed
    new_resp = client.post(
        "/api/robot/status-update",
        headers={"X-Device-Token": "rotated-new-token-xyz987"},
        json={"device_id": "ultron-esp32-01", "state": "speaking"},
    )
    assert new_resp.status_code == 200
    assert new_resp.json()["mood"] == "SPEAKING"


def test_rate_limiter_enforces_limit(client, monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("RATE_LIMIT_REQUESTS", "2")
    monkeypatch.setenv("RATE_LIMIT_WINDOW_SECONDS", "60")
    get_settings.cache_clear()
    rate_limiter.reset()

    headers = {"X-Device-Token": "device-secret-token-abcdef"}
    payload = {"device_id": "ultron-esp32-01", "state": "idle"}
    assert client.post("/api/robot/status-update", headers=headers, json=payload).status_code == 200
    assert client.post("/api/robot/status-update", headers=headers, json=payload).status_code == 200
    third = client.post("/api/robot/status-update", headers=headers, json=payload)
    assert third.status_code == 429


def test_redact_secrets_scrubs_configured_keys_and_patterns(client) -> None:
    from app.security.authentication import redact_secrets

    leaked = (
        "Auth failed for sk-test-super-secret-key-9999 and "
        "device-secret-token-abcdef and sk_abcdef1234567890"
    )
    cleaned = redact_secrets(leaked)
    assert "sk-test-super-secret-key-9999" not in cleaned
    assert "device-secret-token-abcdef" not in cleaned
    assert "sk_abcdef1234567890" not in cleaned
    assert "[REDACTED]" in cleaned
