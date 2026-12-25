# ACHU AI Control Center — ULTRON AI Cloud Voice Robot

Complete cloud backend, futuristic React control dashboard, and **ESP32-S3 V4** firmware (with **GC9A01A 240×240 Round Color TFT**) for **ULTRON AI / ACHU AI**, a bilingual (English and Malayalam) Wi-Fi voice assistant deskbot.

```
INMP441 Mic -> ESP32-S3 (Shared I2S0 RX WAV) -> HTTPS Cloud API (/api/robot/ask)
  -> Gemini / OpenAI STT + Chat (+ SQLite Memory + Google Search)
  -> ElevenLabs TTS (Multi-Key Auto Credit Failover -> Edge-TTS Fallback)
  -> 16 kHz, Mono, Signed 16-bit Little-Endian Raw PCM
  -> ESP32-S3 (Shared I2S0 TX) -> MAX98357A -> 8-Ohm Speaker + GC9A01A Round TFT
```

---

## Project Structure

```text
achu-ai/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── routes/          # health.py, robot.py, chat.py, conversations.py, settings.py
│   │   ├── services/        # speech_to_text.py, ai_chat.py, text_to_speech.py, audio_converter.py
│   │   ├── database/        # database.py, models.py (SQLite now, PostgreSQL-ready)
│   │   └── security/        # authentication.py (device token + rate limiting)
│   ├── tests/               # pytest unit, audio format, auth, and persistence tests
│   ├── requirements.txt
│   ├── Dockerfile
│   ├── render.yaml
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/      # ShellLayout, RobotOledPreview
│   │   ├── pages/           # Overview, LiveChat, VoiceLab, RobotMonitor, History, Settings
│   │   ├── services/        # api.ts, audioUtils.ts (WAV encoder + raw PCM player)
│   │   ├── hooks/           # useWavRecorder.ts
│   │   ├── types/
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   ├── vercel.json
│   └── .env.example
└── firmware/
    └── achu_ai_robot.ino    # ESP32-C3 Arduino firmware with OLED animations & touch control
```

---

## 1. Installing Dependencies

### Backend Requirements
- Python 3.11+ (tested on Python 3.12)
- FFmpeg (`ffmpeg` on PATH, or bundled automatically via `imageio-ffmpeg` in `requirements.txt`; Docker installs native `ffmpeg` via `apt-get`)

```bash
cd achu-ai/backend
python -m venv .venv

# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install --upgrade pip
pip install -r requirements.txt
```

### Frontend Requirements
- Node.js 18+ and npm

```bash
cd achu-ai/frontend
npm install
```

---

## 2. Creating an OpenAI API Key

1. Sign in at [platform.openai.com](https://platform.openai.com/).
2. Open **API keys** -> **Create new secret key**.
3. Copy the key (`sk-...`) and ensure billing/credits are enabled for:
   - `gpt-4o-mini-transcribe` (Speech-to-Text)
   - `gpt-4.1-mini` (Responses API)
   - `gpt-4o-mini-tts` (Text-to-Speech)
4. Store this key **only** in backend environment variables (`OPENAI_API_KEY`). Never place it in frontend `.env` files or ESP32 firmware.

---

## 3. Configuring Environment Variables

### Backend (`achu-ai/backend/.env`)
Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Generate a secure random `DEVICE_AUTH_TOKEN` for your ESP32-C3:

```bash
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Key variables in `backend/.env`:
- `OPENAI_API_KEY`: Your OpenAI secret key.
- `DEVICE_AUTH_TOKEN`: Secret token sent by the ESP32-C3 in `X-Device-Token`.
- `OPENAI_STT_MODEL`: Default `gpt-4o-mini-transcribe`.
- `OPENAI_CHAT_MODEL`: Default `gpt-4.1-mini`.
- `OPENAI_TTS_MODEL`: Default `gpt-4o-mini-tts`.
- `OPENAI_TTS_VOICE`: Default `alloy` (configurable via dashboard).
- `DATABASE_URL`: Default `sqlite:///./achu_ai.db` (swap to `postgresql+psycopg://...` when scaling).
- `CORS_ORIGINS`: Comma-separated frontend origins (e.g., `http://localhost:5173,https://your-app.vercel.app`).

### Frontend (`achu-ai/frontend/.env`)
Copy `.env.example` to `.env`:
- For local development with Vite proxy: leave `VITE_API_BASE_URL=` empty or `http://localhost:8000`.
- For Vercel production: set `VITE_API_BASE_URL=https://your-achu-ai-backend.onrender.com`.

---

## 4. Running Locally

### Start Backend
```bash
cd achu-ai/backend
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
Verify health: open `http://localhost:8000/api/health` or `http://localhost:8000/docs`.

### Start Frontend
```bash
cd achu-ai/frontend
npm run dev
```
Open `http://localhost:5173`.

### Run Backend Tests
```bash
cd achu-ai/backend
pytest -v
```

---

## 5. Deploying the Backend to Render

1. Push `achu-ai/` to a GitHub repository.
2. In Render, click **New + -> Web Service** (or **Blueprint** using `achu-ai/backend/render.yaml`).
3. Configure:
   - **Root Directory**: `achu-ai/backend`
   - **Runtime**: `Docker` (uses `achu-ai/backend/Dockerfile`, which installs `ffmpeg` and runs `uvicorn`)
   - **Health Check Path**: `/api/health`
4. Add Environment Variables in Render:
   - `OPENAI_API_KEY`: your OpenAI secret key
   - `DEVICE_AUTH_TOKEN`: strong random token
   - `CORS_ORIGINS`: `https://your-frontend.vercel.app`
   - Optional: attach a Render Persistent Disk mounted at `/data` and keep `DATABASE_URL=sqlite:////data/achu_ai.db` (or set `DATABASE_URL` to a managed PostgreSQL URL).

---

## 6. Deploying the Frontend to Vercel

1. In Vercel, import your GitHub repository.
2. Set **Root Directory** to `achu-ai/frontend`.
3. Framework preset: **Vite** (`npm run build`, output `dist`).
4. Add Environment Variables in Vercel:
   - `BACKEND_URL=https://your-achu-ai-backend.onrender.com` *(recommended: routes all `/api/*` requests through Vercel's server-side proxy [api/[...path].ts](api/[...path].ts) with zero CORS preflight delay)*.
   - Optional: also set `VITE_API_BASE_URL=https://your-achu-ai-backend.onrender.com` if you want direct browser EventSource (`/api/robot/events`) real-time streaming from Render.
5. Deploy, then add your Vercel URL (`https://your-frontend.vercel.app`) to `CORS_ORIGINS` on Render.

---

## 7. Connecting the ESP32-S3 V4 Deskbot

### Exact Pin Assignments (ESP32-S3 V4)

| Component | Signal | GPIO / Value |
|---|---|---|
| GC9A01A Round TFT (240×240 SPI) | SCLK | GPIO 12 |
| GC9A01A Round TFT (240×240 SPI) | MOSI | GPIO 11 |
| GC9A01A Round TFT (240×240 SPI) | DC | GPIO 9 |
| GC9A01A Round TFT (240×240 SPI) | CS | GPIO 10 |
| GC9A01A Round TFT (240×240 SPI) | RST | GPIO 8 |
| INMP441 Mic (Shared I2S0 RX) | SD | GPIO 16 |
| MAX98357A Amp (Shared I2S0 TX) | DIN | GPIO 17 |
| Shared I2S Clocks | WS / LRC | GPIO 13 |
| Shared I2S Clocks | BCLK / SCK | GPIO 14 |
| TTP223 Touch | OUT | GPIO 7 |

### Flashing Firmware
1. Open `achu-ai/firmware/achu_ai_robot.ino` in Arduino IDE.
2. Install ESP32 board support (`esp32` by Espressif) and select **ESP32S3 Dev Module** (enable PSRAM if your module has OPI/QSPI PSRAM).
3. Install libraries: **Adafruit GFX Library** and **Adafruit GC9A01A** (WiFi, WebServer, ESPmDNS, HTTPClient are built in).
4. Update `WIFI_SSID`, `WIFI_PASSWORD`, `BACKEND_URL`, and `DEVICE_TOKEN` (must match your Render `DEVICE_AUTH_TOKEN`).
5. Upload to ESP32-S3:
   - **Touch sensor (GPIO 7)**: records 3s audio at 16 kHz, sends WAV to `/api/robot/ask`, streams 16 kHz mono PCM to MAX98357A, and displays expressive faces on the GC9A01A round TFT.
   - **Deskbot Control UI**: control all 17 faces, 8 extras, 5 dance party animations, and "Say Something" directly from the **Hardware** tab in the web dashboard OR locally on your Wi-Fi at `http://ultron.local`.

---

## 8. API Endpoints Reference

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Server status, AI config, FFmpeg & DB readiness, uptime |
| `POST` | `/api/robot/ask` | Device Token | Accepts WAV + `session_id` + `device_id`, returns raw 16kHz mono s16le PCM + mood/transcript headers |
| `POST` | `/api/robot/status-update` | Device Token | ESP32 telemetry & state/mood heartbeat (`listening`, `thinking`, `speaking`, `idle`, `offline`) |
| `GET` | `/api/robot/status` | Dashboard | Robot connection status, hardware telemetry, aggregate counts |
| `POST` | `/api/chat` | Dashboard | JSON text chat with persistent session memory |
| `POST` | `/api/robot/text-to-speech` | Dashboard | Synthesizes text to raw 16kHz mono s16le PCM |
| `POST` | `/api/voice-lab/transcribe` | Dashboard | Tests WAV speech-to-text recognition |
| `POST` | `/api/voice-lab/ask` | Dashboard | Runs full voice pipeline from browser mic/WAV |
| `GET` | `/api/conversations` | Dashboard | Lists and searches persistent conversation sessions |
| `GET` | `/api/conversations/{session_id}` | Dashboard | Returns full session messages |
| `DELETE` | `/api/conversations/{session_id}` | Dashboard | Deletes a conversation session |
| `GET`/`PUT` | `/api/settings` | Dashboard | Reads/updates non-secret model, voice, memory settings & rotates device token |

---

## 9. Testing Through the Web Dashboard

1. Open **Overview** to confirm Cloud status is `Operational` and `OPENAI_API_KEY` is configured.
2. Open **Voice Lab** -> click **Record Browser Mic** (or upload a `.wav` file) -> click **Run Full Voice Pipeline** to test English or Malayalam speech recognition, AI reply, and 16 kHz mono PCM playback directly in the browser.
3. Open **Live AI Chat** to test multi-turn conversation memory and click **Speak** on any reply.
4. Open **Robot Monitor** once your ESP32-C3 connects to verify live Wi-Fi RSSI, heartbeat timestamps, sample rate, and OLED mood state.

---

## 10. Troubleshooting Audio & Network Issues

- **401 Unauthorized from ESP32**: Verify `X-Device-Token` in `achu_ai_robot.ino` matches `DEVICE_AUTH_TOKEN` on the backend (or the rotated token set in Dashboard Settings).
- **Garbled/Static Speaker Output**: Confirm `MAX98357A` is powered by a clean `5V` rail with shared GND to the ESP32-C3, and check that `L/R` on the INMP441 is tied to `GND` (Left channel).
- **Very Quiet Microphone Recording**: Check `INMP441` `VDD` is `3.3V` (not 5V) and `L/R` is grounded. Adjust the `>> 14` bit-shift in `recordWavFromMic()` (`>> 13` for more gain, `>> 15` if clipping).
- **Render Cold Starts**: Render Free tier sleeps after 15 minutes of inactivity; the first ESP32 request after sleep may take 20–40 seconds to wake the container. Use `/api/health` in an uptime monitor or upgrade to a paid Render instance for instant response.
- **CORS Errors on Vercel**: Ensure your exact Vercel URL (`https://...vercel.app`, no trailing slash) is listed in backend `CORS_ORIGINS`.
