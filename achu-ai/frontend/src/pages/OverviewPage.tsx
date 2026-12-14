import {
  Activity,
  Cpu,
  History,
  MessageSquare,
  Mic,
  RefreshCw,
  Server,
  Settings,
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
import { RobotOledPreview } from "../components/RobotOledPreview";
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
  if (hour < 12) return "Good Morning,";
  if (hour < 17) return "Good Afternoon,";
  return "Good Evening,";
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
    (readyChecks.filter(Boolean).length / readyChecks.length) * 100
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
    <div className="space-y-5">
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

      {/* Row 1: Greeting Hero + Date / Cloud Card */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="glass-panel relative overflow-hidden p-5 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm text-zinc-400">{getGreeting()}</p>
              <h2 className="mt-0.5 text-2xl font-semibold tracking-tight text-white">
                ULTRON AI
              </h2>
              <p className="mt-1 max-w-md text-xs text-zinc-400">
                {robot?.online
                  ? `Connected to ${robot.device_id} · Active voice & OLED telemetry live.`
                  : "Cloud pipeline ready. Tap your ESP32-C3 sensor or test in Voice Lab."}
              </p>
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

          {/* Glowing telemetry wave inspired by reference */}
          <div className="mt-4 h-14 w-full">
            <svg viewBox="0 0 600 70" className="h-full w-full overflow-visible">
              <defs>
                <linearGradient id="heroWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.2" />
                  <stop offset="50%" stopColor="#60A5FA" stopOpacity="1" />
                  <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.8" />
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

        <div className="glass-panel flex flex-col justify-between p-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-base font-medium text-white">{clock.date}</p>
              <p className="text-xs text-zinc-400">{clock.day}</p>
            </div>
            <span className="rounded-lg border border-blue-500/30 bg-blue-500/15 px-2.5 py-1 font-mono text-[11px] uppercase text-blue-300">
              {health?.ai_provider || "gemini"}
            </span>
          </div>

          <div className="my-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-blue-500/30 bg-blue-500/15">
                <Server className="h-5 w-5 text-blue-300" />
              </div>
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
          </div>

          <div className="flex items-center justify-between border-t border-white/[0.07] pt-3 font-mono text-[11px] text-zinc-400">
            <span>Search: {health?.google_search_enabled ? "Google Live" : "Off"}</span>
            <span>TTS: {health?.models.tts || "eleven_turbo_v2_5"}</span>
          </div>
        </div>
      </div>

      {/* Row 2: 3-Column Bento Gauges + HUD OLED Core */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Cloud Readiness + Questions Card */}
        <div className="glass-panel flex flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-white">Pipeline Readiness</h3>
            <span className="font-mono text-xs text-zinc-400">Cloud</span>
          </div>

          <div className="my-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-3xl font-semibold text-white">{readinessPct}%</p>
              <p className="mt-1 text-xs text-zinc-400">
                {readinessPct === 100 ? "All subsystems active" : "Check backend config"}
              </p>
            </div>
            <RingGauge
              percent={readinessPct}
              label={`${readyChecks.filter(Boolean).length}/4`}
              sublabel="Ready"
              gradientId="ringReady"
              fromColor="#38BDF8"
              toColor="#8B5CF6"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-3">
            <div>
              <p className="text-[11px] text-zinc-400">Total Questions</p>
              <p className="mt-0.5 text-lg font-semibold text-white">
                {metrics?.total_questions ?? 0}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-zinc-400">Sessions Saved</p>
              <p className="mt-0.5 text-lg font-semibold text-white">
                {metrics?.total_conversations ?? 0}
              </p>
            </div>
          </div>
        </div>

        {/* HUD OLED Reticle Card */}
        <div className="glass-panel p-5">
          <RobotOledPreview
            mood={robot?.mood || "IDLE"}
            state={robot?.state || "offline"}
            online={robot?.online ?? false}
          />
          <div className="mt-2 flex items-center justify-between border-t border-white/[0.07] pt-2.5 text-xs">
            <span className="text-zinc-400">Device ID</span>
            <span className="font-mono text-zinc-200">
              {robot?.device_id || "ultron-esp32-01"}
            </span>
          </div>
        </div>

        {/* System Status Bars Card */}
        <div className="glass-panel flex flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-white">System Status</h3>
            <span className="font-mono text-xs text-blue-300">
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
                <span className="text-zinc-400">Audio & FFmpeg</span>
                <span className="font-mono text-zinc-200">{audioPipelinePct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500 transition-all duration-500"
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
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all duration-500"
                  style={{ width: `${wifiPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-zinc-400">AI Response Speed</span>
                <span className="font-mono text-zinc-200">{latencyPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-all duration-500"
                  style={{ width: `${latencyPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: 7-Day Pill Bar Chart + Quick Action Shortcuts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="glass-panel p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-white">7 Day Voice & Chat Activity</h3>
              <p className="text-xs text-zinc-400">
                Persisted robot voice turns vs dashboard text conversations.
              </p>
            </div>
            <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 font-mono text-[11px] text-violet-300">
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
            <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-white/10 text-sm text-zinc-400">
              Send a message in Live AI Chat or speak via Voice Lab to populate activity bars.
            </div>
          )}
        </div>

        {/* Shortcuts Bento Card inspired by reference */}
        <div className="glass-panel flex flex-col justify-between p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-medium text-white">Quick Shortcuts</h3>
            <Sparkles className="h-4 w-4 text-violet-400" />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: "Chat", icon: MessageSquare, target: "chat" as DashboardSection },
              { label: "Voice Lab", icon: Mic, target: "voicelab" as DashboardSection },
              { label: "Monitor", icon: Cpu, target: "monitor" as DashboardSection },
              { label: "History", icon: History, target: "history" as DashboardSection },
              { label: "Settings", icon: Settings, target: "settings" as DashboardSection },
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
                  className="glass-subpanel flex flex-col items-center justify-center gap-1.5 px-2 py-4 text-xs font-medium text-zinc-300 transition-all duration-300 hover:border-blue-400/45 hover:bg-[#192036] hover:text-white active:scale-[0.97]"
                >
                  <Icon className="h-4 w-4 text-blue-400" />
                  <span>{tile.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#121624] px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-zinc-400">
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
