import { useRef } from "react";
import { Cpu, HeartPulse, Mic, Radar, Radio, RefreshCw, Volume2, Wifi } from "lucide-react";
import { AnimatedText } from "../components/AnimatedText";
import { HudIconBadge } from "../components/HudIconBadge";
import { RobotOledPreview } from "../components/RobotOledPreview";
import { useSectionMotion } from "../hooks/useSectionMotion";
import type { RobotStatusResponse } from "../types";

interface RobotMonitorPageProps {
  robotStatus: RobotStatusResponse | null;
  onRefresh: () => void;
}

const PIN_MAP = [
  { subsystem: "INMP441 Microphone (I2S RX)", pins: "SCK=GPIO 4 · WS=GPIO 5 · SD=GPIO 6 · L/R=GND · 3.3V" },
  { subsystem: "MAX98357A Amplifier (I2S TX)", pins: "BCLK=GPIO 0 · LRC=GPIO 1 · DIN=GPIO 3 · VIN=5V" },
  { subsystem: "SSD1306 OLED (128x64 I2C)", pins: "SDA=GPIO 8 · SCL=GPIO 9 · Addr=0x3C" },
  { subsystem: "TTP223 Touch Sensor", pins: "OUT=GPIO 7" },
];

export function RobotMonitorPage({ robotStatus, onRefresh }: RobotMonitorPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  useSectionMotion(pageRef, []);

  const robot = robotStatus?.robot;
  const wifiPct =
    robot?.wifi_rssi !== null && robot?.wifi_rssi !== undefined
      ? Math.max(5, Math.min(100, Math.round(((robot.wifi_rssi + 100) / 60) * 100)))
      : robot?.online
      ? 85
      : 0;

  return (
    <div ref={pageRef} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <HudIconBadge icon={Radar} tone="violet" />
          <div>
            <p className="hud-kicker">ESP32-C3 Super Mini Hardware</p>
            <AnimatedText
              text="UNIT TELEMETRY"
              as="h2"
              mode="chars"
              className="mt-0.5 text-xl font-bold tracking-wider text-white sm:text-2xl"
            />
            <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
              Real-time heartbeat freshness, I2S peripheral state, and OLED expression link.
            </p>
          </div>
        </div>
        <button type="button" onClick={onRefresh} className="btn-secondary text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Poll Unit</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Hardware Telemetry Matrix */}
        <div className="hud-card glass-panel space-y-4 p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3.5">
            <div className="flex items-center gap-2.5">
              <HudIconBadge
                icon={Radio}
                tone={robot?.online ? "emerald" : "blue"}
                size="sm"
              />
              <div>
                <p className="text-sm font-semibold text-white">
                  {robot?.device_id || "ultron-esp32-01"}
                </p>
                <p className="font-mono text-[11px] text-zinc-400">
                  Wi-Fi Signal Strength: {wifiPct}%
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-3 py-1 font-mono text-[11px] font-medium ${
                robot?.online
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-white/10 bg-[#14192A] text-zinc-400"
              }`}
            >
              {robot?.online ? "LINK ACTIVE" : "STANDBY"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <HeartPulse className="h-4 w-4 text-blue-400" />
                <span>Last Heartbeat</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.last_heartbeat
                  ? new Date(robot.last_heartbeat).toLocaleString()
                  : "Awaiting ESP32 heartbeat"}
              </p>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Cpu className="h-4 w-4 text-violet-400" />
                <span>State & Mood</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {(robot?.state || "offline").toUpperCase()} / {robot?.mood || "IDLE"}
              </p>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Mic className="h-4 w-4 text-sky-400" />
                <span>Microphone (INMP441)</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.mic_status || "unreported"} · {robot?.sample_rate || 16000} Hz
              </p>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Volume2 className="h-4 w-4 text-emerald-400" />
                <span>Speaker (MAX98357A)</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.speaker_status || "unreported"} · s16le Mono
              </p>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="inline-flex items-center gap-2">
                  <Wifi className="h-4 w-4 text-blue-400" />
                  <span>Wi-Fi RSSI / IP</span>
                </span>
                <span className="font-mono text-zinc-300">{wifiPct}%</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.wifi_rssi !== null && robot?.wifi_rssi !== undefined
                  ? `${robot.wifi_rssi} dBm`
                  : "N/A"}
                {robot?.ip_address ? ` · ${robot.ip_address}` : ""}
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="hud-bar h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500"
                  style={{ width: `${wifiPct}%` }}
                />
              </div>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Cpu className="h-4 w-4 text-violet-300" />
                <span>Firmware Version</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.firmware_version || "Not yet reported"}
              </p>
            </div>
          </div>
        </div>

        {/* Live OLED Mirror */}
        <div className="hud-card glass-panel flex flex-col justify-between space-y-4 p-5">
          <RobotOledPreview
            mood={robot?.mood || "IDLE"}
            state={robot?.state || "offline"}
            online={robot?.online ?? false}
          />
          <div className="glass-subpanel p-3 text-xs leading-relaxed text-zinc-400">
            Single I2S peripheral (`I2S_NUM_0`) switches cleanly between RX (INMP441) and TX (MAX98357A) playback.
          </div>
        </div>
      </div>

      {/* Hardware Pin Assignments */}
      <div className="hud-card glass-panel p-5">
        <div className="mb-3.5 flex items-center gap-2.5">
          <HudIconBadge icon={Cpu} tone="blue" size="sm" />
          <h3 className="text-sm font-semibold text-white">
            ESP32-C3 Super Mini Bus Pinout
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {PIN_MAP.map((row) => (
            <div key={row.subsystem} className="glass-subpanel p-3.5">
              <p className="text-sm font-medium text-violet-200">{row.subsystem}</p>
              <p className="mt-1 font-mono text-xs text-zinc-300">{row.pins}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
