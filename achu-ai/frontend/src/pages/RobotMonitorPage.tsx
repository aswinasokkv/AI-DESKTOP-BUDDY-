import { useRef } from "react";
import { Cpu, HeartPulse, Mic, Radio, RefreshCw, Volume2, Wifi } from "lucide-react";
import { AnimatedIcon } from "../components/AnimatedIcon";
import { AnimatedText } from "../components/AnimatedText";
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
      ? Math.max(8, Math.min(100, Math.round(((robot.wifi_rssi + 100) / 60) * 100)))
      : robot?.online
      ? 90
      : 0;

  return (
    <div ref={pageRef} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <AnimatedText
            text="Hardware Monitor"
            as="h2"
            mode="words"
            className="font-display text-xl font-semibold text-white"
          />
          <p className="text-xs text-zinc-400 sm:text-sm">
            Live ESP32-C3 telemetry, heartbeat freshness, and OLED display state.
          </p>
        </div>
        <button type="button" onClick={onRefresh} className="btn-secondary text-xs">
          <AnimatedIcon icon={RefreshCw} mode="spin" className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Hardware Telemetry Card */}
        <div className="hud-card glass-panel space-y-4 p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
            <div className="flex items-center gap-2.5">
              <AnimatedIcon icon={Radio} mode={robot?.online ? "pulse" : "float"} className={`h-4 w-4 ${robot?.online ? "text-emerald-400" : "text-zinc-500"}`} />
              <span className="text-sm font-medium text-white">
                {robot?.device_id || "ultron-esp32-01"}
              </span>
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <HeartPulse className="h-3.5 w-3.5 text-[#DFC5FE]" />
                <span>Last Heartbeat</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.last_heartbeat
                  ? new Date(robot.last_heartbeat).toLocaleString()
                  : "Awaiting heartbeat"}
              </p>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Cpu className="h-3.5 w-3.5 text-[#C4A7E7]" />
                <span>State & Mood</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {(robot?.state || "offline").toUpperCase()} / {robot?.mood || "IDLE"}
              </p>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Mic className="h-3.5 w-3.5 text-[#DFC5FE]" />
                <span>Microphone (INMP441)</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.mic_status || "unreported"} · {robot?.sample_rate || 16000} Hz
              </p>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Speaker (MAX98357A)</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.speaker_status || "unreported"} · s16le Mono
              </p>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="inline-flex items-center gap-2">
                  <Wifi className="h-3.5 w-3.5 text-[#C4A7E7]" />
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
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="hud-bar h-full rounded-full bg-[#DFC5FE]"
                  style={{ width: `${wifiPct}%` }}
                />
              </div>
            </div>

            <div className="glass-subpanel p-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Cpu className="h-3.5 w-3.5 text-zinc-400" />
                <span>Firmware Version</span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-white sm:text-sm">
                {robot?.firmware_version || "Not yet reported"}
              </p>
            </div>
          </div>
        </div>

        {/* Live OLED Mirror */}
        <div className="hud-card glass-panel afterglow-card flex flex-col items-center justify-between space-y-4 p-5 text-center">
          <div className="w-full text-left">
            <h3 className="text-sm font-medium text-white">OLED Expression</h3>
            <p className="text-[11px] text-zinc-400">SSD1306 128×64 mirror</p>
          </div>
          <RobotOledPreview
            mood={robot?.mood || "IDLE"}
            state={robot?.state || "offline"}
            online={robot?.online ?? false}
            size="hero"
          />
          <p className="text-xs leading-relaxed text-zinc-400">
            Single I2S bus switches between RX (INMP441) and TX (MAX98357A).
          </p>
        </div>
      </div>

      {/* Hardware Pin Assignments */}
      <div className="hud-card glass-panel p-5">
        <h3 className="mb-3 text-base font-medium text-white">ESP32-C3 Pin Mapping</h3>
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
