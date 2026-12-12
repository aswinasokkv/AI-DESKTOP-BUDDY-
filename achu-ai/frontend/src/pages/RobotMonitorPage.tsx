import { Cpu, HeartPulse, Mic, Radio, Volume2, Wifi } from "lucide-react";
import { RobotOledPreview } from "../components/RobotOledPreview";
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
  const robot = robotStatus?.robot;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-white">Robot Monitor</h2>
          <p className="text-sm text-zinc-400">
            Live ESP32-C3 hardware telemetry, heartbeat freshness, and SSD1306 OLED mood state.
          </p>
        </div>
        <button type="button" onClick={onRefresh} className="btn-secondary">
          Poll Robot Status
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Hardware Telemetry Card */}
        <div className="glass-panel space-y-4 p-5 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <Radio className={`h-5 w-5 ${robot?.online ? "text-emerald-400" : "text-zinc-500"}`} />
              <span className="text-base font-medium text-white">
                {robot?.device_id || "ultron-esp32-01"}
              </span>
            </div>
            <span
              className={`rounded-full border px-3 py-0.5 text-xs font-medium ${
                robot?.online
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-zinc-700 bg-[#272727] text-zinc-400"
              }`}
            >
              {robot?.online ? "ONLINE" : "OFFLINE"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="glass-subpanel p-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <HeartPulse className="h-4 w-4 text-blue-400" />
                <span>Last Heartbeat</span>
              </div>
              <p className="mt-1.5 font-mono text-sm text-white">
                {robot?.last_heartbeat
                  ? new Date(robot.last_heartbeat).toLocaleString()
                  : "Awaiting ESP32 heartbeat"}
              </p>
            </div>

            <div className="glass-subpanel p-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Cpu className="h-4 w-4 text-violet-400" />
                <span>Operating State & Mood</span>
              </div>
              <p className="mt-1.5 font-mono text-sm text-white">
                {(robot?.state || "offline").toUpperCase()} / {robot?.mood || "IDLE"}
              </p>
            </div>

            <div className="glass-subpanel p-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Mic className="h-4 w-4 text-sky-400" />
                <span>Microphone (INMP441)</span>
              </div>
              <p className="mt-1.5 font-mono text-sm text-white">
                {robot?.mic_status || "unreported"} · {robot?.sample_rate || 16000} Hz
              </p>
            </div>

            <div className="glass-subpanel p-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Volume2 className="h-4 w-4 text-emerald-400" />
                <span>Speaker (MAX98357A)</span>
              </div>
              <p className="mt-1.5 font-mono text-sm text-white">
                {robot?.speaker_status || "unreported"} · 16-bit Mono PCM
              </p>
            </div>

            <div className="glass-subpanel p-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Wifi className="h-4 w-4 text-blue-400" />
                <span>Wi-Fi RSSI / IP</span>
              </div>
              <p className="mt-1.5 font-mono text-sm text-white">
                {robot?.wifi_rssi !== null && robot?.wifi_rssi !== undefined
                  ? `${robot.wifi_rssi} dBm`
                  : "N/A"}
                {robot?.ip_address ? ` · ${robot.ip_address}` : ""}
              </p>
            </div>

            <div className="glass-subpanel p-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Cpu className="h-4 w-4 text-zinc-400" />
                <span>Firmware Version</span>
              </div>
              <p className="mt-1.5 font-mono text-sm text-white">
                {robot?.firmware_version || "Not yet reported"}
              </p>
            </div>
          </div>
        </div>

        {/* Live OLED Mirror */}
        <div className="glass-panel space-y-4 p-5">
          <RobotOledPreview
            mood={robot?.mood || "IDLE"}
            state={robot?.state || "offline"}
            online={robot?.online ?? false}
          />
          <div className="rounded-xl border border-white/10 bg-[#1F1F1F]/70 p-3 text-xs text-zinc-400">
            ESP32-C3 uses a single I2S peripheral (`I2S_NUM_0`) and switches cleanly between RX (INMP441) and TX (MAX98357A).
          </div>
        </div>
      </div>

      {/* Hardware Pin Assignments */}
      <div className="glass-panel p-5">
        <h3 className="mb-3 text-base font-medium text-white">
          ESP32-C3 Super Mini Hardware Pinout
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {PIN_MAP.map((row) => (
            <div key={row.subsystem} className="glass-subpanel p-3">
              <p className="text-sm font-medium text-blue-300">{row.subsystem}</p>
              <p className="mt-1 font-mono text-xs text-zinc-300">{row.pins}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
