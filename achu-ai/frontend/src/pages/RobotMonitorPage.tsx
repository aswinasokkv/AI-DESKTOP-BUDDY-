import { useEffect, useRef, useState } from "react";
import {
  Cpu,
  HeartPulse,
  Mic,
  Music,
  Radio,
  RefreshCw,
  Send,
  Sparkles,
  Volume2,
  Wifi,
} from "lucide-react";
import { AnimatedIcon } from "../components/AnimatedIcon";
import { AnimatedText } from "../components/AnimatedText";
import { RobotOledPreview } from "../components/RobotOledPreview";
import { useSectionMotion } from "../hooks/useSectionMotion";
import { api } from "../services/api";
import { rawPcmBytesToWavUrl } from "../services/audioUtils";
import type {
  DeskbotDance,
  DeskbotExtra,
  DeskbotFace,
  RobotStatusResponse,
} from "../types";

interface RobotMonitorPageProps {
  robotStatus: RobotStatusResponse | null;
  onRefresh: () => void;
}

const FACE_BUTTONS: DeskbotFace[] = [
  "neutral",
  "happy",
  "sad",
  "angry",
  "surprised",
  "sleepy",
  "love",
  "wink",
  "curious",
  "hearts",
  "stars",
  "laughing",
  "crying",
  "dizzy",
  "squint",
  "eyeroll",
  "glitch",
];

const SAY_PRESETS = [
  "Hello!",
  "Good morning!",
  "Time for a break!",
  "I love you",
];

const DANCE_BUTTONS: Array<{ id: DeskbotDance; label: string }> = [
  { id: "robo_boogie", label: "Robo Boogie" },
  { id: "happy_bounce", label: "Happy Bounce" },
  { id: "moon_sway", label: "Moon Sway" },
  { id: "surprise_me", label: "Surprise me" },
  { id: "stop", label: "Stop" },
];

const EXTRA_BUTTONS: DeskbotExtra[] = [
  "hearts",
  "question",
  "exclaim",
  "sweat",
  "zzz",
  "notes",
  "blush",
  "none",
];

const PIN_MAP = [
  {
    subsystem: "GC9A01A Round TFT (240×240 SPI)",
    pins: "SCLK=GPIO 12 · MOSI=GPIO 11 · DC=GPIO 9 · CS=GPIO 10 · RST=GPIO 8",
  },
  {
    subsystem: "INMP441 Microphone (Shared I2S RX)",
    pins: "SD=GPIO 16 · WS=GPIO 13 · BCLK=GPIO 14 · L/R=GND · VDD=3.3V",
  },
  {
    subsystem: "MAX98357A Amplifier (Shared I2S TX)",
    pins: "DIN=GPIO 17 · WS=GPIO 13 · BCLK=GPIO 14 · VIN=5V",
  },
  {
    subsystem: "TTP223 Touch Sensor",
    pins: "OUT=GPIO 7 · ESP32-S3 V4 (Full-Duplex I2S0)",
  },
];

export function RobotMonitorPage({ robotStatus, onRefresh }: RobotMonitorPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  useSectionMotion(pageRef, []);

  const robot = robotStatus?.robot;
  const deviceId = robot?.device_id || "ultron-esp32-01";

  const [selectedFace, setSelectedFace] = useState<DeskbotFace>(robot?.face || "happy");
  const [selectedExtra, setSelectedExtra] = useState<DeskbotExtra>(robot?.extra || "none");
  const [selectedDance, setSelectedDance] = useState<DeskbotDance>(robot?.dance || "stop");
  const [sayText, setSayText] = useState("");
  const [playInBrowser, setPlayInBrowser] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (robot?.face) setSelectedFace(robot.face);
    if (robot?.extra) setSelectedExtra(robot.extra);
    if (robot?.dance) setSelectedDance(robot.dance);
  }, [robot?.face, robot?.extra, robot?.dance]);

  const wifiPct =
    robot?.wifi_rssi !== null && robot?.wifi_rssi !== undefined
      ? Math.max(8, Math.min(100, Math.round(((robot.wifi_rssi + 100) / 60) * 100)))
      : robot?.online
      ? 90
      : 0;

  const dispatchCommand = async (
    commandType: "face" | "extra" | "dance",
    value: string,
    label: string,
  ) => {
    setError(null);
    setBusyAction(`${commandType}:${value}`);
    if (commandType === "face") {
      setSelectedFace(value as DeskbotFace);
      setSelectedDance("stop");
    } else if (commandType === "extra") {
      setSelectedExtra(value as DeskbotExtra);
    } else if (commandType === "dance") {
      setSelectedDance(value as DeskbotDance);
      if (value === "stop") setSelectedFace("neutral");
    }

    try {
      await api.sendRobotCommand({
        device_id: deviceId,
        command_type: commandType,
        value,
      });
      setFeedback(`Sent ${label} to ${deviceId}`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send command.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSay = async (message: string) => {
    const cleaned = message.trim();
    if (!cleaned) return;
    setError(null);
    setBusyAction("say");
    try {
      await api.sendRobotCommand({
        device_id: deviceId,
        command_type: "say",
        value: cleaned,
      });
      setFeedback(`Queued speech "${cleaned}" for ${deviceId}`);

      if (playInBrowser) {
        const { pcmBuffer } = await api.synthesizeSpeechPcm({
          text: cleaned,
          emotion: "happy",
        });
        const wavUrl = rawPcmBytesToWavUrl(pcmBuffer);
        const audio = new Audio(wavUrl);
        audio.onended = () => URL.revokeObjectURL(wavUrl);
        audio.onerror = () => URL.revokeObjectURL(wavUrl);
        await audio.play();
      }
      if (cleaned === sayText.trim()) {
        setSayText("");
      }
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to speak message.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div ref={pageRef} className="space-y-4">
      {/* Header matching Deskbot status line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <AnimatedText
              text="ULTRON"
              as="h2"
              mode="words"
              className="font-display text-xl font-bold tracking-tight text-white"
            />
            <span className="font-display text-xl font-semibold text-sky-400">deskbot</span>
          </div>
          <p className="font-mono text-xs text-zinc-400">
            {robot?.online ? "Online" : "Standby"}
            {robot?.ip_address ? ` at ${robot.ip_address}` : " · cloud relay"} · ultron.local · WiFi{" "}
            {robot?.wifi_rssi !== null && robot?.wifi_rssi !== undefined
              ? `${robot.wifi_rssi} dBm`
              : "N/A"}
          </p>
        </div>
        <button type="button" onClick={onRefresh} className="btn-secondary text-xs">
          <AnimatedIcon icon={RefreshCw} mode="spin" className="h-3.5 w-3.5" />
          <span>Sync Unit</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {feedback && !error && (
        <div className="rounded-2xl border border-sky-400/25 bg-sky-500/10 px-4 py-2 text-xs text-sky-200">
          {feedback}
        </div>
      )}

      {/* Main Deskbot Studio Grid: Left Controls + Right Round GC9A01A Screen */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Deskbot Control Panel (FACE, SAY SOMETHING, DANCE PARTY, EXTRAS) */}
        <div className="hud-card glass-panel space-y-5 p-5 lg:col-span-7">
          {/* FACE (17 expressions) */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                FACE
              </h3>
              <span className="font-mono text-[11px] text-sky-300">{selectedFace}</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {FACE_BUTTONS.map((faceName) => {
                const active = selectedFace === faceName && selectedDance === "stop";
                return (
                  <button
                    key={faceName}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void dispatchCommand("face", faceName, `face "${faceName}"`)}
                    className={`rounded-xl border px-2 py-2.5 text-xs font-medium transition-all duration-150 ${
                      active
                        ? "border-sky-300/70 bg-sky-400 text-[#06111E] shadow-[0_0_20px_-4px_rgba(56,189,248,0.8)] font-semibold"
                        : "border-white/[0.08] bg-[#161C2F]/80 text-zinc-200 hover:border-sky-400/40 hover:bg-[#1E2740]"
                    }`}
                  >
                    {faceName}
                  </button>
                );
              })}
            </div>
          </section>

          {/* SAY SOMETHING */}
          <section className="border-t border-white/[0.06] pt-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                SAY SOMETHING
              </h3>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400">
                <input
                  type="checkbox"
                  checked={playInBrowser}
                  onChange={(e) => setPlayInBrowser(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-400"
                />
                <span>Also preview audio in browser</span>
              </label>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSay(sayText);
              }}
              className="space-y-2.5"
            >
              <input
                type="text"
                value={sayText}
                onChange={(e) => setSayText(e.target.value)}
                placeholder="Type a message for ULTRON to say..."
                className="input-field text-xs sm:text-sm"
              />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <button
                  type="submit"
                  disabled={busyAction === "say" || !sayText.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-300/50 bg-sky-400/90 px-3 py-2 text-xs font-semibold text-[#06111E] transition hover:bg-sky-300 disabled:opacity-45"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{busyAction === "say" ? "Speaking..." : "Say it"}</span>
                </button>
                {SAY_PRESETS.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    disabled={busyAction === "say"}
                    onClick={() => void handleSay(phrase)}
                    className="rounded-xl border border-white/[0.08] bg-[#161C2F]/80 px-2.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-sky-400/40 hover:bg-[#1E2740] disabled:opacity-45"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
            </form>
          </section>

          {/* DANCE PARTY */}
          <section className="border-t border-white/[0.06] pt-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                <Music className="h-3.5 w-3.5 text-[#DFC5FE]" />
                <span>DANCE PARTY</span>
              </h3>
              <span className="font-mono text-[11px] text-[#DFC5FE]">
                {selectedDance === "stop" ? "idle" : selectedDance.replace("_", " ")}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {DANCE_BUTTONS.map((dance) => {
                const active = selectedDance === dance.id && dance.id !== "stop";
                return (
                  <button
                    key={dance.id}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void dispatchCommand("dance", dance.id, `dance "${dance.label}"`)
                    }
                    className={`rounded-xl border px-2.5 py-2.5 text-xs font-medium transition-all ${
                      active
                        ? "border-purple-300/70 bg-[#DFC5FE] text-[#0B0A10] font-semibold shadow-[0_0_20px_-4px_rgba(223,197,254,0.8)]"
                        : dance.id === "stop"
                        ? "border-rose-400/25 bg-rose-500/10 text-rose-200 hover:border-rose-400/50"
                        : "border-white/[0.08] bg-[#161C2F]/80 text-zinc-200 hover:border-purple-300/40 hover:bg-[#1E2740]"
                    }`}
                  >
                    {dance.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* EXTRAS */}
          <section className="border-t border-white/[0.06] pt-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                <Sparkles className="h-3.5 w-3.5 text-sky-300" />
                <span>EXTRAS</span>
              </h3>
              <span className="font-mono text-[11px] text-zinc-400">{selectedExtra}</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {EXTRA_BUTTONS.map((ex) => {
                const active = selectedExtra === ex;
                return (
                  <button
                    key={ex}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void dispatchCommand("extra", ex, `extra "${ex}"`)}
                    className={`rounded-xl border px-2 py-2.5 text-xs font-medium transition-all ${
                      active
                        ? "border-sky-300/70 bg-sky-400 text-[#06111E] font-semibold shadow-[0_0_16px_-4px_rgba(56,189,248,0.75)]"
                        : "border-white/[0.08] bg-[#161C2F]/80 text-zinc-200 hover:border-sky-400/40 hover:bg-[#1E2740]"
                    }`}
                  >
                    {ex}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: ROBOT'S SCREEN (240x240 Round GC9A01A TFT Mirror) + Quick Telemetry */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          <div className="hud-card glass-panel afterglow-card flex flex-1 flex-col items-center justify-between space-y-4 p-6 text-center">
            <div className="flex w-full items-center justify-between">
              <div className="text-left">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-400">
                  ROBOT&apos;S SCREEN
                </p>
                <p className="text-xs text-zinc-300">
                  {robot?.display_model || "GC9A01A 240×240 Round TFT"}
                </p>
              </div>
              <span
                className={`rounded-full border px-3 py-0.5 font-mono text-[11px] ${
                  robot?.online
                    ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-300"
                    : "border-white/[0.08] bg-white/[0.03] text-zinc-400"
                }`}
              >
                {robot?.online ? "Connected" : "Standby"}
              </span>
            </div>

            <RobotOledPreview
              mood={robot?.mood || "HAPPY"}
              state={robot?.state || "idle"}
              online={robot?.online ?? false}
              face={selectedFace}
              extra={selectedExtra}
              dance={selectedDance}
              size="hero"
              showRobotBody
            />

            <p className="max-w-xs text-xs leading-relaxed text-zinc-400">
              Commands push over cloud queue to <span className="font-mono text-zinc-200">{deviceId}</span>{" "}
              and also work locally on Wi-Fi at <span className="font-mono text-sky-300">http://ultron.local</span>.
            </p>
          </div>

          {/* Live Hardware Telemetry Compact Grid */}
          <div className="hud-card glass-panel p-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-medium text-white">
              <AnimatedIcon
                icon={Radio}
                mode={robot?.online ? "pulse" : "float"}
                className={`h-4 w-4 ${robot?.online ? "text-emerald-400" : "text-zinc-500"}`}
              />
              <span>ESP32-S3 Telemetry</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="glass-subpanel p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <HeartPulse className="h-3.5 w-3.5 text-[#DFC5FE]" />
                  <span>Heartbeat</span>
                </div>
                <p className="mt-1 truncate font-mono text-xs text-white">
                  {robot?.last_heartbeat
                    ? new Date(robot.last_heartbeat).toLocaleTimeString()
                    : "Awaiting"}
                </p>
              </div>

              <div className="glass-subpanel p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Cpu className="h-3.5 w-3.5 text-sky-300" />
                  <span>Board / FW</span>
                </div>
                <p className="mt-1 truncate font-mono text-xs text-white">
                  {robot?.mcu_board || "ESP32-S3"} · {robot?.firmware_version || "4.1.0-s3"}
                </p>
              </div>

              <div className="glass-subpanel p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Mic className="h-3.5 w-3.5 text-[#DFC5FE]" />
                  <span>INMP441 Mic</span>
                </div>
                <p className="mt-1 truncate font-mono text-xs text-white">
                  {robot?.sample_rate || 16000} Hz · I2S0 RX
                </p>
              </div>

              <div className="glass-subpanel p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>MAX98357A</span>
                </div>
                <p className="mt-1 truncate font-mono text-xs text-white">
                  s16le → 32-bit TX
                </p>
              </div>

              <div className="glass-subpanel col-span-2 p-3">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Wifi className="h-3.5 w-3.5 text-[#C4A7E7]" />
                    <span>Wi-Fi Signal ({robot?.ip_address || "unreported"})</span>
                  </span>
                  <span className="font-mono text-zinc-300">{wifiPct}%</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="hud-bar h-full rounded-full bg-gradient-to-r from-sky-400 to-[#DFC5FE]"
                    style={{ width: `${wifiPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Updated ESP32-S3 V4 Hardware Pin Assignments */}
      <div className="hud-card glass-panel p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-medium text-white">ESP32-S3 V4 Pin Mapping</h3>
          <span className="rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-0.5 font-mono text-[11px] text-sky-300">
            GC9A01A + Shared I2S0 Full-Duplex
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {PIN_MAP.map((row) => (
            <div key={row.subsystem} className="glass-subpanel p-3.5">
              <p className="text-sm font-medium text-[#DFC5FE]">{row.subsystem}</p>
              <p className="mt-1 font-mono text-xs text-zinc-300">{row.pins}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
