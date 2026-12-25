"""API endpoint, persistence, and end-to-end voice pipeline tests."""

from __future__ import annotations

from types import SimpleNamespace
from urllib.parse import unquote

from tests.conftest import build_sine_wav_bytes


class _FakeSpeechResponse:
    def __init__(self, payload: bytes) -> None:
        self._payload = payload

    def read(self) -> bytes:
        return self._payload


class _FakeOpenAIClient:
    """Stub OpenAI SDK client capturing arguments and returning deterministic responses."""

    def __init__(self, transcript: str = "Hello Ultron", reply: str = "Hello! I am ready to help.") -> None:
        self.captured_histories: list[list[dict]] = []
        self._transcript = transcript
        self._reply = reply

        self.audio = SimpleNamespace(
            transcriptions=SimpleNamespace(create=self._transcribe),
            speech=SimpleNamespace(create=self._speak),
        )
        self.responses = SimpleNamespace(create=self._respond)

    def _transcribe(self, **_kwargs):
        return SimpleNamespace(text=self._transcript)

    def _respond(self, **kwargs):
        self.captured_histories.append(list(kwargs.get("input", [])))
        return SimpleNamespace(output_text=self._reply)

    def _speak(self, **_kwargs):
        # Return valid 24 kHz WAV so FFmpeg converts it down to 16 kHz mono s16le PCM
        wav_bytes = build_sine_wav_bytes(sample_rate=24000, channels=1, duration_seconds=0.3)
        return _FakeSpeechResponse(wav_bytes)


def test_health_and_robot_status_endpoints(client) -> None:
    health = client.get("/api/health")
    assert health.status_code == 200
    h = health.json()
    assert h["status"] == "ok"
    assert h["database_ok"] is True
    assert h["ffmpeg_available"] is True
    assert h["models"]["chat"] == "gpt-4.1-mini"
    assert h["models"]["stt"] == "gpt-4o-mini-transcribe"
    assert h["models"]["tts"] == "gpt-4o-mini-tts"

    # Update robot telemetry and query GET /api/robot/status
    client.post(
        "/api/robot/status-update",
        headers={"X-Device-Token": "device-secret-token-abcdef"},
        json={
            "device_id": "ultron-esp32-01",
            "state": "listening",
            "wifi_rssi": -48,
            "ip_address": "192.168.1.42",
            "sample_rate": 16000,
            "mic_status": "INMP441 ready",
            "speaker_status": "MAX98357A ready",
            "firmware_version": "1.0.0",
        },
    )

    status_resp = client.get("/api/robot/status")
    assert status_resp.status_code == 200
    s = status_resp.json()
    assert s["robot"]["online"] is True
    assert s["robot"]["state"] == "listening"
    assert s["robot"]["mood"] == "LISTENING"
    assert s["robot"]["wifi_rssi"] == -48
    assert s["robot"]["sample_rate"] == 16000


def test_chat_persists_context_and_deletes_cleanly(client, monkeypatch) -> None:
    fake_ai = _FakeOpenAIClient(reply="Nice to meet you, Aswin!")
    monkeypatch.setattr("app.services.ai_chat.get_openai_client", lambda: fake_ai)

    turn1 = client.post(
        "/api/chat",
        json={"session_id": "sess-memory-1", "message": "My name is Aswin."},
    )
    assert turn1.status_code == 200
    assert turn1.json()["response"] == "Nice to meet you, Aswin!"

    turn2 = client.post(
        "/api/chat",
        json={"session_id": "sess-memory-1", "message": "What is my name?"},
    )
    assert turn2.status_code == 200

    # Second turn must include prior user + assistant context in input messages
    assert len(fake_ai.captured_histories) == 2
    second_input = fake_ai.captured_histories[1]
    assert [m["role"] for m in second_input] == ["user", "assistant", "user"]
    assert second_input[0]["content"] == "My name is Aswin."

    # Verify list & detail endpoints
    listing = client.get("/api/conversations?search=Aswin")
    assert listing.status_code == 200
    assert listing.json()["count"] == 1
    assert listing.json()["conversations"][0]["message_count"] == 4

    detail = client.get("/api/conversations/sess-memory-1")
    assert detail.status_code == 200
    assert len(detail.json()["messages"]) == 4

    # Delete conversation
    deleted = client.delete("/api/conversations/sess-memory-1")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True

    missing = client.get("/api/conversations/sess-memory-1")
    assert missing.status_code == 404


def test_robot_ask_returns_raw_pcm_and_bilingual_headers(client, monkeypatch) -> None:
    fake_ai = _FakeOpenAIClient(
        transcript="നമസ്കാരം അച്ചു",
        reply="നമസ്കാരം! ഞാൻ സഹായിക്കാൻ തയ്യാറാണ്.",
    )
    monkeypatch.setattr("app.services.speech_to_text.get_openai_client", lambda: fake_ai)
    monkeypatch.setattr("app.services.ai_chat.get_openai_client", lambda: fake_ai)
    monkeypatch.setattr("app.services.text_to_speech.get_openai_client", lambda: fake_ai)

    input_wav = build_sine_wav_bytes(sample_rate=16000, channels=1, duration_seconds=0.35)
    resp = client.post(
        "/api/robot/ask",
        headers={"X-Device-Token": "device-secret-token-abcdef"},
        files={"audio": ("esp32_mic.wav", input_wav, "audio/wav")},
        data={"session_id": "esp32-sess-01", "device_id": "ultron-esp32-01"},
    )

    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/octet-stream"
    pcm = resp.content
    assert int(resp.headers["content-length"]) == len(pcm)
    assert len(pcm) > 0
    assert len(pcm) % 2 == 0
    assert not pcm.startswith(b"RIFF")
    assert unquote(resp.headers["x-transcript"]) == "നമസ്കാരം അച്ചു"
    assert unquote(resp.headers["x-answer"]) == "നമസ്കാരം! ഞാൻ സഹായിക്കാൻ തയ്യാറാണ്."
    assert resp.headers["x-robot-mood"] in {"SPEAKING", "HAPPY"}

    # Confirm turn was saved in SQLite
    convo = client.get("/api/conversations/esp32-sess-01")
    assert convo.status_code == 200
    assert len(convo.json()["messages"]) == 2


def test_robot_text_to_speech_returns_raw_pcm(client, monkeypatch) -> None:
    fake_ai = _FakeOpenAIClient()
    monkeypatch.setattr("app.services.text_to_speech.get_openai_client", lambda: fake_ai)

    resp = client.post(
        "/api/robot/text-to-speech",
        json={"text": "Systems online and ready.", "voice": "nova"},
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/octet-stream"
    assert resp.headers["x-sample-rate"] == "16000"
    assert resp.headers["x-channels"] == "1"
    assert resp.headers["x-bit-depth"] == "16"
    assert int(resp.headers["content-length"]) == len(resp.content)
    assert not resp.content.startswith(b"RIFF")


def test_elevenlabs_tts_routes_voice_id_and_requires_api_key(client, monkeypatch) -> None:
    # Without ELEVENLABS_API_KEY, returns 503 with clear setup message
    missing = client.post(
        "/api/robot/text-to-speech",
        json={"text": "Testing ElevenLabs voice.", "voice": "ufIE5LzEQaxC6o6nZyLw"},
    )
    assert missing.status_code == 503

    # With ELEVENLABS_API_KEY, calls ElevenLabs API and converts audio to raw 16kHz mono PCM
    from app.config import get_settings

    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test-key-12345")
    get_settings.cache_clear()

    captured = {}

    class _FakeHttpResponse:
        status_code = 200
        content = b"\x01\x00" * 4000
        text = ""

    def _fake_httpx_post(url, **kwargs):
        captured["url"] = url
        captured["headers"] = kwargs.get("headers")
        captured["json"] = kwargs.get("json")
        captured["params"] = kwargs.get("params")
        return _FakeHttpResponse()

    class _FakePool:
        def post(self, url, **kwargs):
            return _fake_httpx_post(url, **kwargs)

    monkeypatch.setattr("app.services.text_to_speech.get_http_client", lambda: _FakePool())

    ok = client.post(
        "/api/robot/text-to-speech",
        json={
            "text": "Hello from ElevenLabs!",
            "voice": "ufIE5LzEQaxC6o6nZyLw",
            "model": "eleven_multilingual_v2",
        },
    )
    assert ok.status_code == 200
    assert captured["url"] == "https://api.elevenlabs.io/v1/text-to-speech/ufIE5LzEQaxC6o6nZyLw"
    assert captured["params"]["output_format"] == "pcm_16000"
    assert captured["headers"]["xi-api-key"] == "el-test-key-12345"
    assert captured["json"]["model_id"] == "eleven_multilingual_v2"
    assert ok.headers["x-tts-voice"] == "ufIE5LzEQaxC6o6nZyLw"
    assert len(ok.content) == 8000


def test_elevenlabs_v3_emotion_tags_and_chat_emotion_stripping(client, monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test-key-12345")
    get_settings.cache_clear()

    # Chat emotion prefix [EMOTION:excited] should be parsed into emotion field and stripped from response text
    fake_ai = _FakeOpenAIClient(reply="[EMOTION:excited] That is awesome news!")
    monkeypatch.setattr("app.services.ai_chat.get_openai_client", lambda: fake_ai)
    chat_resp = client.post(
        "/api/chat",
        json={"session_id": "emo-sess-1", "message": "I finished my robot!"},
    )
    assert chat_resp.status_code == 200
    assert chat_resp.json()["emotion"] == "excited"
    assert chat_resp.json()["mood"] == "HAPPY"
    assert chat_resp.json()["response"] == "That is awesome news!"

    # ElevenLabs v3 should inject expressive emotion tag and return X-TTS-Emotion
    captured = {}

    class _FakeHttpResponse:
        status_code = 200
        content = b"\x02\x00" * 2000
        text = ""

    def _fake_httpx_post(url, **kwargs):
        captured["json"] = kwargs.get("json")
        return _FakeHttpResponse()

    class _FakePool:
        def post(self, url, **kwargs):
            return _fake_httpx_post(url, **kwargs)

    monkeypatch.setattr("app.services.text_to_speech.get_http_client", lambda: _FakePool())

    tts_resp = client.post(
        "/api/robot/text-to-speech",
        json={
            "text": "That is awesome news!",
            "voice": "JBFqnCBsd6RMkjVDRZzb",
            "model": "eleven_v3",
            "emotion": "excited",
        },
    )
    assert tts_resp.status_code == 200
    assert tts_resp.headers["x-tts-emotion"] == "excited"
    assert captured["json"]["model_id"] == "eleven_v3"
    assert captured["json"]["text"].startswith("[excited]")


def test_google_search_service_parses_serper_results(client, monkeypatch) -> None:
    from app.config import get_settings
    from app.services.web_search import search_google

    monkeypatch.setenv("SERPER_API_KEY", "serper-test-key")
    get_settings.cache_clear()

    class _FakeSerperResponse:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {
                "answerBox": {"title": "Weather", "answer": "29°C"},
                "organic": [
                    {
                        "title": "Kochi Weather",
                        "snippet": "Partly cloudy 29°C.",
                        "displayedLink": "weather.example.com",
                    }
                ],
            }

    class _FakeSerperPool:
        def post(self, *_args, **_kwargs):
            return _FakeSerperResponse()

    monkeypatch.setattr(
        "app.services.web_search.get_http_client",
        lambda: _FakeSerperPool(),
    )

    result = search_google("Kochi weather")
    assert result["query"] == "Kochi weather"
    assert result["answer_box"]["answer"] == "29°C"
    assert result["results"][0]["title"] == "Kochi Weather"


def test_gemini_fallback_on_503_unavailable(client, monkeypatch) -> None:
    from types import SimpleNamespace
    from app.services.runtime_config import generate_gemini_with_fallback

    calls = []

    class _FakeModels:
        def generate_content(self, **kwargs):
            calls.append(kwargs["model"])
            if kwargs["model"] == "gemini-3.5-flash-lite":
                raise RuntimeError("503 UNAVAILABLE. This model is currently experiencing high demand.")
            return SimpleNamespace(text="Fallback reply")

    fake_client = SimpleNamespace(models=_FakeModels())
    monkeypatch.setattr("app.services.runtime_config.time.sleep", lambda _s: None)

    resp, used_model = generate_gemini_with_fallback(
        client=fake_client,
        primary_model="gemini-3.5-flash-lite",
        contents="Hello",
    )
    assert resp.text == "Fallback reply"
    assert used_model == "gemini-3.1-flash-lite"
    assert calls == [
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
    ]


def test_realtime_bus_publishes_events_on_status_update(client) -> None:
    import asyncio
    from app.services.realtime_bus import realtime_bus

    async def _exercise():
        loop = asyncio.get_running_loop()
        q = realtime_bus.subscribe(loop)
        try:
            resp = client.post(
                "/api/robot/status-update",
                headers={"X-Device-Token": "device-secret-token-abcdef"},
                json={"device_id": "ultron-esp32-01", "state": "listening"},
            )
            assert resp.status_code == 200
            await asyncio.sleep(0.05)
            assert not q.empty()
            msg = await q.get()
            assert '"robot_status"' in msg
            assert '"LISTENING"' in msg
        finally:
            realtime_bus.unsubscribe(loop, q)

    asyncio.run(_exercise())


def test_dashboard_bootstrap_returns_combined_payload_without_secrets(client) -> None:
    resp = client.get("/api/dashboard/bootstrap")
    assert resp.status_code == 200
    data = resp.json()
    assert set(data.keys()) == {"health", "robot_status", "analytics", "settings"}
    assert data["health"]["status"] == "ok"
    assert "sk-test-super-secret-key-9999" not in str(data)


def test_gemini_single_pass_voice_ask_saves_turn_and_returns_pcm(client, monkeypatch) -> None:
    from types import SimpleNamespace
    from app.config import get_settings

    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key-for-tests")
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test-key-12345")
    get_settings.cache_clear()

    gemini_calls = []

    class _FakeModels:
        def generate_content(self, **kwargs):
            gemini_calls.append(kwargs["model"])
            return SimpleNamespace(
                text="TRANSCRIPT: Hello Ultron\nREPLY: [EMOTION:excited] Hey! Ready when you are!"
            )

    monkeypatch.setattr(
        "app.services.ai_chat.get_gemini_client",
        lambda: SimpleNamespace(models=_FakeModels()),
    )

    class _FakeHttpResponse:
        status_code = 200
        content = b"\x01\x00" * 1600
        text = ""

    class _FakePool:
        def post(self, *_args, **_kwargs):
            return _FakeHttpResponse()

    monkeypatch.setattr("app.services.text_to_speech.get_http_client", lambda: _FakePool())

    input_wav = build_sine_wav_bytes(sample_rate=16000, channels=1, duration_seconds=0.35)
    resp = client.post(
        "/api/robot/ask",
        headers={"X-Device-Token": "device-secret-token-abcdef"},
        files={"audio": ("esp32_mic.wav", input_wav, "audio/wav")},
        data={"session_id": "gemini-fast-01", "device_id": "ultron-esp32-01"},
    )

    assert resp.status_code == 200
    # Single-pass Gemini must invoke generate_content only ONCE instead of separate STT + Chat calls
    assert len(gemini_calls) == 1
    assert unquote(resp.headers["x-transcript"]) == "Hello Ultron"
    assert unquote(resp.headers["x-answer"]) == "Hey! Ready when you are!"
    assert resp.headers["x-robot-mood"] == "HAPPY"
    assert len(resp.content) == 3200


def test_gemini_strips_thinking_config_on_400_invalid_argument() -> None:
    from types import SimpleNamespace
    from google.genai import types as genai_types
    from app.services.runtime_config import generate_gemini_with_fallback

    seen_thinking = []

    class _FakeModels:
        def generate_content(self, **kwargs):
            cfg = kwargs.get("config")
            seen_thinking.append(getattr(cfg, "thinking_config", None))
            if getattr(cfg, "thinking_config", None) is not None:
                raise RuntimeError(
                    "400 INVALID_ARGUMENT. {'error': {'code': 400, 'message': 'Request contains an invalid argument.'}}"
                )
            return SimpleNamespace(text="Recovered without thinking_config")

    cfg = genai_types.GenerateContentConfig(
        system_instruction="test",
        thinking_config=genai_types.ThinkingConfig(thinking_budget=0),
    )
    resp, _used = generate_gemini_with_fallback(
        client=SimpleNamespace(models=_FakeModels()),
        primary_model="gemini-3.5-flash-lite",
        contents="Hi",
        config=cfg,
    )
    assert resp.text == "Recovered without thinking_config"
    assert seen_thinking[0] is not None
    assert seen_thinking[1] is None


def test_chat_stream_emits_deltas_strips_emotion_and_persists_turn(client, monkeypatch) -> None:
    import json
    from types import SimpleNamespace
    from app.config import get_settings

    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key-for-tests")
    get_settings.cache_clear()

    class _FakeModels:
        def generate_content_stream(self, **_kwargs):
            yield SimpleNamespace(text="[EMOTION:happy] Hello ")
            yield SimpleNamespace(text="from Ultron!")

    monkeypatch.setattr(
        "app.services.ai_chat.get_gemini_client",
        lambda: SimpleNamespace(models=_FakeModels()),
    )

    resp = client.post(
        "/api/chat/stream",
        json={"session_id": "stream-sess-1", "message": "Hi there!"},
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/event-stream")

    events = [
        json.loads(line[5:].strip())
        for line in resp.text.splitlines()
        if line.startswith("data:")
    ]
    deltas = "".join(e["text"] for e in events if e.get("type") == "delta")
    done_evts = [e for e in events if e.get("type") == "done"]

    assert deltas == "Hello from Ultron!"
    assert len(done_evts) == 1
    assert done_evts[0]["emotion"] == "happy"
    assert done_evts[0]["response"] == "Hello from Ultron!"

    convo = client.get("/api/conversations/stream-sess-1")
    assert convo.status_code == 200
    assert len(convo.json()["messages"]) == 2


def test_elevenlabs_multi_key_credit_failover_and_pool_reset(client, monkeypatch) -> None:
    from app.config import get_settings

    key1 = "sk_key_one_exhausted_0001"
    key2 = "sk_key_two_healthy_0002"
    key3 = "sk_key_three_backup_0003"
    monkeypatch.setenv("ELEVENLABS_API_KEYS", f"{key1},{key2},{key3}")
    get_settings.cache_clear()

    used_keys: list[str] = []

    class _FakeResp:
        def __init__(self, code: int, content: bytes, text: str = "") -> None:
            self.status_code = code
            self.content = content
            self.text = text

    class _FakePool:
        def post(self, _url, **kwargs):
            k = kwargs["headers"]["xi-api-key"]
            used_keys.append(k)
            if k == key1:
                return _FakeResp(
                    401,
                    b"",
                    '{"detail":{"status":"quota_exceeded","message":"This request exceeds your quota"}}',
                )
            return _FakeResp(200, b"\x01\x00" * 1600, "")

    monkeypatch.setattr("app.services.text_to_speech.get_http_client", lambda: _FakePool())

    r1 = client.post(
        "/api/robot/text-to-speech",
        json={"text": "Testing failover.", "voice": "JBFqnCBsd6RMkjVDRZzb", "model": "eleven_turbo_v2_5"},
    )
    assert r1.status_code == 200
    assert used_keys == [key1, key2]

    # Second request should jump straight to healthy key2 without retrying exhausted key1
    r2 = client.post(
        "/api/robot/text-to-speech",
        json={"text": "Second turn.", "voice": "JBFqnCBsd6RMkjVDRZzb", "model": "eleven_turbo_v2_5"},
    )
    assert r2.status_code == 200
    assert used_keys == [key1, key2, key2]

    # Settings must expose masked pool status without leaking full keys
    st = client.get("/api/settings").json()
    assert key1 not in str(st)
    assert key2 not in str(st)
    assert st["elevenlabs_pool"]["total_keys"] == 3
    assert st["elevenlabs_pool"]["available_keys"] == 2
    assert st["elevenlabs_pool"]["exhausted_keys"] == 1
    assert st["elevenlabs_pool"]["active_key_index"] == 2

    # Reset pool clears cooldowns
    reset = client.post("/api/settings/elevenlabs/reset").json()
    assert reset["elevenlabs_pool"]["available_keys"] == 3
    assert reset["elevenlabs_pool"]["exhausted_keys"] == 0


def test_elevenlabs_all_keys_exhausted_falls_back_to_edge_tts(client, monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("ELEVENLABS_API_KEYS", "sk_dead_key_0001,sk_dead_key_0002")
    get_settings.cache_clear()

    class _QuotaResp:
        status_code = 402
        content = b""
        text = '{"detail":{"status":"quota_exceeded","message":"Out of credits"}}'

    class _DeadPool:
        def post(self, *_args, **_kwargs):
            return _QuotaResp()

    monkeypatch.setattr("app.services.text_to_speech.get_http_client", lambda: _DeadPool())
    monkeypatch.setattr("app.services.text_to_speech._run_edge_tts_sync", lambda _t, _v: b"fake-mp3")
    monkeypatch.setattr(
        "app.services.text_to_speech.convert_audio_to_pcm",
        lambda _b, input_format="mp3": b"\x03\x00" * 1000,
    )

    resp = client.post(
        "/api/robot/text-to-speech",
        json={"text": "Fallback to edge.", "voice": "JBFqnCBsd6RMkjVDRZzb", "model": "eleven_turbo_v2_5"},
    )
    assert resp.status_code == 200
    assert resp.headers["x-tts-model"] == "edge-tts"
    assert len(resp.content) == 2000


def test_deskbot_command_queue_polling_and_device_tts(client, monkeypatch) -> None:
    fake_ai = _FakeOpenAIClient()
    monkeypatch.setattr("app.services.text_to_speech.get_openai_client", lambda: fake_ai)

    # Queue face, extra, dance, and say commands from dashboard
    c1 = client.post("/api/robot/command", json={"device_id": "ultron-esp32-01", "command_type": "face", "value": "laughing"})
    assert c1.status_code == 200
    assert c1.json()["face"] == "laughing"

    c2 = client.post("/api/robot/command", json={"device_id": "ultron-esp32-01", "command_type": "extra", "value": "hearts"})
    assert c2.status_code == 200
    assert c2.json()["extra"] == "hearts"

    c3 = client.post("/api/robot/command", json={"device_id": "ultron-esp32-01", "command_type": "dance", "value": "robo_boogie"})
    assert c3.status_code == 200
    assert c3.json()["dance"] == "robo_boogie"

    c4 = client.post("/api/robot/command", json={"device_id": "ultron-esp32-01", "command_type": "say", "value": "Good morning!"})
    assert c4.status_code == 200

    # Status reflects new deskbot state without falsely setting online=True
    st = client.get("/api/robot/status").json()
    assert st["robot"]["online"] is False
    assert st["robot"]["face"] == "laughing"
    assert st["robot"]["extra"] == "hearts"
    assert st["robot"]["dance"] == "robo_boogie"

    # Polling requires device token
    unauth = client.get("/api/robot/commands/next?device_id=ultron-esp32-01")
    assert unauth.status_code == 401

    headers = {"X-Device-Token": "device-secret-token-abcdef"}
    polled = [
        client.get("/api/robot/commands/next?device_id=ultron-esp32-01", headers=headers).json()
        for _ in range(5)
    ]
    assert [p["command_type"] for p in polled[:4]] == ["face", "extra", "dance", "say"]
    assert [p["value"] for p in polled[:4]] == ["laughing", "hearts", "robo_boogie", "Good morning!"]
    assert polled[4]["has_command"] is False

    # Polling commands must keep robot marked online with a fresh heartbeat
    st_after_poll = client.get("/api/robot/status").json()
    assert st_after_poll["robot"]["online"] is True
    assert st_after_poll["robot"]["state"] == "idle"

    # Device TTS endpoint requires device token and returns raw 16kHz PCM
    unauth_tts = client.post("/api/robot/device-tts", json={"text": "Good morning!"})
    assert unauth_tts.status_code == 401

    dev_tts = client.post("/api/robot/device-tts", headers=headers, json={"text": "Good morning!"})
    assert dev_tts.status_code == 200
    assert dev_tts.headers["content-type"] == "application/octet-stream"
    assert len(dev_tts.content) > 0
    assert not dev_tts.content.startswith(b"RIFF")






