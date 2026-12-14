import { useRef } from "react";
import {
  Activity,
  AudioWaveform,
  Compass,
  Cpu,
  Database,
  Gauge,
  Radar,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Sparkles,
  Wifi,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnimatedText } from "../components/AnimatedText";
import { HudIconBadge } from "../components/HudIconBadge";
import { RobotOledPreview } from "../components/RobotOledPreview";
import { useSectionMotion } from "../hooks/useSectionMotion";
import type {
  AnalyticsResponse,
  DashboardSection,
  HealthResponse,
  RobotStatusResponse,
} from "../types";

interface OverviewPageProps {
  health: HealthResponse | null;
  robotStatus: RobotStatusResponse | null;
  analytics: AnalyticsResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onNavigate?: (section: DashboardSection) => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good Morning, Commander";
  if (hour < 17) return "Good Afternoon, Commander";
  return "Good Evening, Commander";
}

function formatClock(): { time: string; date: string; day: string } {
  const now = new Date();
  return {
    time: now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    date: now.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }),
    day: now.toLocaleDateString([], { weekday: "long" }),
  };
}

function formatUptime(seconds: number | undefined): string {
  if (!seconds && seconds !== 0) return "Unavailable";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function RingGauge({
  percent,
  label,
  sublabel,
  gradientId,
  fromColor,
  toColor,
}: {
  percent: number;
  label: string;
  sublabel: string;
  gradientId: string;
  fromColor: string;
  toColor: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96">
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={fromColor} />
            <stop offset="100%" stopColor={toColor} />
          </linearGradient>
        </defs>
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="8"
        />
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-700 ease-achu"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-base font-semibold text-white">{label}</span>
        <span className="text-[10px] text-zinc-400">{sublabel}</span>
      </div>
    </div>
  );
}

export function OverviewPage({
  health,
  robotStatus,
  analytics,
  loading,
  error,
  onRefresh,
  onNavigate,
}: OverviewPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  useSectionMotion(pageRef, [loading]);

  const robot = robotStatus?.robot;
  const metrics = robotStatus?.metrics;
  const clock = formatClock();

  const readyChecks = [
    Boolean(health?.database_ok),
    Boolean(health?.ffmpeg_available),
    Boolean(health?.ai_configured),
    Boolean(health?.google_search_enabled),
  ];
  const readinessPct = Math.round(
    (readyChecks.filter(Boolean).length / readyChecks.length) * 100,
  );

  const latencyPct =
    metrics?.avg_processing_ms !== null && metrics?.avg_processing_ms !== undefined
      ? Math.max(12, Math.min(100, Math.round(100 - metrics.avg_processing_ms / 45)))
      : health?.status === "ok"
      ? 92
      : 0;

  const wifiPct =
    robot?.wifi_rssi !== null && robot?.wifi_rssi !== undefined
      ? Math.max(5, Math.min(100, Math.round(((robot.wifi_rssi + 100) / 60) * 100)))
      : robot?.online
      ? 85
      : 0;

  const audioPipelinePct = health?.ffmpeg_available ? 100 : 0;

  if (loading && !robotStatus) {
    return (
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="glass-panel h-44 animate-pulse md:col-span-2" />
        <div className="glass-panel h-44 animate-pulse" />
        <div className="glass-panel h-52 animate-pulse" />
        <div className="glass-panel h-52 animate-pulse" />
        <div className="glass-panel h-52 animate-pulse" />
      </div>
    );
  }

  return (
    <div ref={pageRef} className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {health && !health.ai_configured && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          No AI provider API key is configured on the backend server yet. Set GEMINI_API_KEY (or OPENAI_API_KEY) in your backend environment variables and redeploy.
        </div>
      )}

      {/* Row 1: HUD Hero Telemetry + Cloud Node Card */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="hud-card glass-panel relative overflow-hidden p-5 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <HudIconBadge icon={Compass} tone="violet" />
              <div>
                <p className="hud-kicker">{getGreeting()}</p>
                <AnimatedText
                  text="ULTRON COMMAND"
                  as="h2"
                  mode="chars"
                  className="mt-1 text-2xl font-bold tracking-wider text-white sm:text-3xl"
                />
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
                  {robot?.online
                    ? `Active telemetry lock on ${robot.device_id}. Voice & OLED reticle synced in real time.`
                    : "Neural voice grid standing by. Tap your ESP32-C3 sensor or launch Neural Chat."}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="rounded-full border border-white/10 bg-[#14192A] px-3 py-1 font-mono text-xs text-zinc-200">
                {clock.time}
              </span>
              <button
                type="button"
                onClick={onRefresh}
                aria-label="Refresh telemetry"
                className="btn-secondary px-2.5 py-1.5 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Sync</span>
              </button>
            </div>
          </div>

          <div className="mt-4 h-14 w-full">
            <svg viewBox="0 0 600 70" className="h-full w-full overflow-visible">
              <defs>
                <linearGradient id="heroWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.25" />
                  <stop offset="50%" stopColor="#60A5FA" stopOpacity="1" />
                  <stop offset="100%" stopColor="#A78BFA" stopOpacity="0.9" />
                </linearGradient>
              </defs>
              <path
                d="M 0 54 C 70 52, 95 44, 150 48 C 210 52, 240 24, 305 32 C 365 40, 410 18, 470 28 C 520 36, 555 16, 600 12"
                fill="none"
                stroke="url(#heroWaveGrad)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="150" cy="48" r="3" fill="#60A5FA" />
              <circle cx="305" cy="32" r="3.5" fill="#93C5FD" />
              <circle cx="470" cy="28" r="3" fill="#A78BFA" />
              <circle cx="596" cy="13" r="4" fill="#C4B5FD" />
            </svg>
          </div>
        </div>

        <div className="hud-card glass-panel flex flex-col justify-between p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-base font-medium text-white">{clock.date}</p>
              <p className="text-xs text-zinc-400">{clock.day}</p>
            </div>
            <span className="rounded-lg border border-violet-400/30 bg-violet-500/15 px-2.5 py-1 font-mono text-[11px] uppercase text-violet-200">
              {health?.ai_provider || "gemini"}
            </span>
          </div>

          <div className="my-4 flex items-center gap-3">
            <HudIconBadge icon={Server} tone="blue" />
            <div>
              <p className="text-xl font-semibold text-white">
                {health?.status === "ok"
                  ? "Operational"
                  : health?.status === "degraded"
                  ? "Degraded"
                  : "Offline"}
              </p>
              <p className="font-mono text-xs text-zinc-400">
                Uptime {formatUptime(health?.uptime_seconds)}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] pt-3 font-mono text-[11px] text-zinc-400">
            <span className="truncate">
              Search: {health?.google_search_enabled ? "Live Web" : "Off"}
            </span>
            <span className="truncate">{health?.models.tts || "eleven_turbo_v2_5"}</span>
          </div>
        </div>
      </div>

      {/* Row 2: 3-Column Bento Gauges + HUD Reticle Core */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="hud-card glass-panel flex flex-col justify-between p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HudIconBadge icon={Gauge} tone="blue" size="sm" />
              <h3 className="text-sm font-medium text-white">Pipeline Readiness</h3>
            </div>
            <span className="font-mono text-xs text-zinc-400">Core</span>
          </div>

          <div className="my-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-3xl font-semibold text-white">{readinessPct}%</p>
              <p className="mt-1 text-xs text-zinc-400">
                {readinessPct === 100 ? "All subsystems active" : "Verify backend env"}
              </p>
            </div>
            <RingGauge
              percent={readinessPct}
              label={`${readyChecks.filter(Boolean).length}/4`}
              sublabel="Active"
              gradientId="ringReady"
              fromColor="#38BDF8"
              toColor="#8B5CF6"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-3">
            <div>
              <p className="text-[11px] text-zinc-400">Total Queries</p>
              <p className="mt-0.5 text-lg font-semibold text-white">
                {metrics?.total_questions ?? 0}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-zinc-400">Memory Threads</p>
              <p className="mt-0.5 text-lg font-semibold text-white">
                {metrics?.total_conversations ?? 0}
              </p>
            </div>
          </div>
        </div>

        <div className="hud-card glass-panel p-5">
          <RobotOledPreview
            mood={robot?.mood || "IDLE"}
            state={robot?.state || "offline"}
            online={robot?.online ?? false}
          />
          <div className="mt-2 flex items-center justify-between border-t border-white/[0.07] pt-2.5 text-xs">
            <span className="text-zinc-400">Unit Identifier</span>
            <span className="font-mono text-zinc-200">
              {robot?.device_id || "ultron-esp32-01"}
            </span>
          </div>
        </div>

        <div className="hud-card glass-panel flex flex-col justify-between p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HudIconBadge icon={Activity} tone="violet" size="sm" />
              <h3 className="text-sm font-medium text-white">Subsystem Matrix</h3>
            </div>
            <span className="font-mono text-xs text-violet-300">
              {metrics?.avg_processing_ms ? `${metrics.avg_processing_ms} ms avg` : "Standby"}
            </span>
          </div>

          <div className="my-3 flex items-center justify-center">
            <RingGauge
              percent={latencyPct}
              label={`${latencyPct}%`}
              sublabel={health?.status === "ok" ? "Optimal" : "Check"}
              gradientId="ringStatus"
              fromColor="#3B82F6"
              toColor="#A78BFA"
            />
          </div>

          <div className="space-y-2.5">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-zinc-400">PCM Audio Engine</span>
                <span className="font-mono text-zinc-200">{audioPipelinePct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="hud-bar h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500"
                  style={{ width: `${audioPipelinePct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-zinc-400">Robot Wi-Fi Link</span>
                <span className="font-mono text-zinc-200">
                  {robot?.wifi_rssi ? `${robot.wifi_rssi} dBm` : robot?.online ? "Online" : "Offline"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="hud-bar h-full rounded-full bg-gradient-to-r from-sky-400 to-blue-500"
                  style={{ width: `${wifiPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-zinc-400">Neural Speed Index</span>
                <span className="font-mono text-zinc-200">{latencyPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="hud-bar h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400"
                  style={{ width: `${latencyPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: 7-Day Pill Bar Chart + Quick Launch Bento Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="hud-card glass-panel p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HudIconBadge icon={Cpu} tone="violet" size="sm" />
              <div>
                <h3 className="text-sm font-medium text-white">7-Day Neural Traffic</h3>
                <p className="text-xs text-zinc-400">
                  Hardware voice interactions vs dashboard prompts.
                </p>
              </div>
            </div>
            <span className="rounded-full border border-violet-400/30 bg-violet-500/10 px-2.5 py-0.5 font-mono text-[11px] text-violet-200">
              Live SQLite
            </span>
          </div>

          {analytics && analytics.activity_series.some((d) => d.voice > 0 || d.text > 0) ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.activity_series}>
                  <defs>
                    <linearGradient id="barVoiceGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#60A5FA" />
                      <stop offset="100%" stopColor="#2563EB" />
                    </linearGradient>
                    <linearGradient id="barTextGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#A78BFA" />
                      <stop offset="100%" stopColor="#7C3AED" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis dataKey="date" stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    contentStyle={{
                      backgroundColor: "#111523",
                      border: "1px solid rgba(139,92,246,0.3)",
                      borderRadius: "12px",
                      color: "#F4F4F5",
                    }}
                  />
                  <Bar dataKey="voice" name="Voice" fill="url(#barVoiceGrad)" radius={[8, 8, 8, 8]} barSize={14} />
                  <Bar dataKey="text" name="Text" fill="url(#barTextGrad)" radius={[8, 8, 8, 8]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-white/10 p-4 text-center text-sm text-zinc-400">
              Send a message in Neural Chat or speak via Voice Synth to populate telemetry bars.
            </div>
          )}
        </div>

        <div className="hud-card glass-panel flex flex-col justify-between p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <HudIconBadge icon={Sparkles} tone="blue" size="sm" />
              <h3 className="text-sm font-medium text-white">Quick Launch</h3>
            </div>
            <span className="hud-kicker">Modules</span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: "Chat", icon: Sparkles, target: "chat" as DashboardSection },
              { label: "Synth", icon: AudioWaveform, target: "voicelab" as DashboardSection },
              { label: "Unit", icon: Radar, target: "monitor" as DashboardSection },
              { label: "Logs", icon: Database, target: "history" as DashboardSection },
              { label: "Config", icon: SlidersHorizontal, target: "settings" as DashboardSection },
              { label: "Sync", icon: Activity, target: null },
            ].map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.label}
                  type="button"
                  onClick={() => {
                    if (tile.target && onNavigate) {
                      onNavigate(tile.target);
                    } else {
                      onRefresh();
                    }
                  }}
                  className="glass-subpanel flex flex-col items-center justify-center gap-1.5 px-2 py-4 text-xs font-medium text-zinc-300 transition-all duration-300 hover:border-violet-400/45 hover:bg-[#192036] hover:text-white active:scale-[0.97]"
                >
                  <Icon className="h-4 w-4 text-violet-300" />
                  <span>{tile.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#121624] px-3 py-2 text-xs">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-zinc-400">
              <Wifi className="h-3.5 w-3.5 text-blue-400" />
              <span>Active Stack</span>
            </span>
            <span className="truncate font-mono text-[11px] text-violet-300">
              {health?.models.chat} · {health?.models.tts}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
