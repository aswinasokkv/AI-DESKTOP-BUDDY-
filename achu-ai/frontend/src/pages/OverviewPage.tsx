import { useRef, useState } from "react";
import {
  ArrowUpRight,
  AudioWaveform,
  Cpu,
  Database,
  Globe,
  RefreshCw,
  Sparkles,
  Wifi,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnimatedIcon } from "../components/AnimatedIcon";
import { AnimatedText } from "../components/AnimatedText";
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

function formatUptime(seconds: number | undefined): string {
  if (!seconds && seconds !== 0) return "Offline";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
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
  useSectionMotion(pageRef, !(loading && !robotStatus));

  const [watchlistFilter, setWatchlistFilter] = useState<"all" | "active" | "offline">("all");
  const [chartSeries, setChartSeries] = useState<"both" | "voice" | "text">("both");

  const robot = robotStatus?.robot;
  const metrics = robotStatus?.metrics;

  const readyChecks = [
    Boolean(health?.database_ok),
    Boolean(health?.ffmpeg_available),
    Boolean(health?.ai_configured),
    Boolean(health?.google_search_enabled),
  ];
  const readinessPct = Math.round(
    (readyChecks.filter(Boolean).length / readyChecks.length) * 100,
  );

  const wifiPct =
    robot?.wifi_rssi !== null && robot?.wifi_rssi !== undefined
      ? Math.max(8, Math.min(100, Math.round(((robot.wifi_rssi + 100) / 60) * 100)))
      : robot?.online
      ? 92
      : 0;

  const subsystemRows = [
    {
      code: "AI",
      name: health?.models.chat || "gemini-3.5-flash-lite",
      subtitle: "Conversation LLM",
      metric: metrics?.avg_processing_ms ? `${metrics.avg_processing_ms} ms` : "Ready",
      delta: health?.ai_configured ? "Active" : "No Key",
      online: Boolean(health?.ai_configured),
    },
    {
      code: "GS",
      name: "Google Search",
      subtitle: "Live Web Grounding",
      metric: health?.google_search_enabled ? "Enabled" : "Off",
      delta: health?.google_search_enabled ? "+Real-time" : "Disabled",
      online: Boolean(health?.google_search_enabled),
    },
    {
      code: "TT",
      name: health?.models.tts || "eleven_turbo_v2_5",
      subtitle: "16 kHz Mono PCM",
      metric: health?.ffmpeg_available ? "FFmpeg OK" : "Missing",
      delta: health?.ffmpeg_available ? "+s16le" : "Error",
      online: Boolean(health?.ffmpeg_available),
    },
    {
      code: "S3",
      name: robot?.device_id || "ultron-esp32-01",
      subtitle: "ESP32-S3 · GC9A01A TFT",
      metric: (robot?.state || "offline").toUpperCase(),
      delta: robot?.online ? "+Linked" : "Standby",
      online: Boolean(robot?.online),
    },
  ].filter((row) => {
    if (watchlistFilter === "active") return row.online;
    if (watchlistFilter === "offline") return !row.online;
    return true;
  });

  if (loading && !robotStatus) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="glass-panel h-72 animate-pulse lg:col-span-4" />
          <div className="glass-panel h-72 animate-pulse lg:col-span-4" />
          <div className="glass-panel h-72 animate-pulse lg:col-span-4" />
        </div>
        <div className="glass-panel h-60 animate-pulse" />
      </div>
    );
  }

  return (
    <div ref={pageRef} className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {health && !health.ai_configured && (
        <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 sm:text-sm">
          AI provider key is not configured on backend server environment variables yet.
        </div>
      )}

      {/* AURA MOBILE QUICK ACTIVITY CARDS (Side-by-side 2-col preview on small screens, cleanly styled) */}
      <div className="grid grid-cols-2 gap-3 sm:hidden">
        <div className="hud-card glass-panel afterglow-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-white">Latency</span>
            <span className="text-[10px] text-zinc-400">
              {health?.status === "ok" ? "online" : "offline"}
            </span>
          </div>
          <svg viewBox="0 0 120 36" className="my-2 h-8 w-full overflow-visible">
            <path
              d="M0 28 C 22 28, 30 12, 48 22 C 62 30, 74 6, 92 20 C 102 27, 110 24, 120 24"
              fill="none"
              stroke="#C4A7E7"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <p className="font-display text-2xl font-semibold text-white">
            {metrics?.avg_processing_ms ?? 0}{" "}
            <span className="text-xs font-normal text-zinc-400">ms</span>
          </p>
        </div>

        <div className="hud-card glass-panel afterglow-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-white">Queries</span>
            <span className="text-[10px] text-zinc-400">Total</span>
          </div>
          <svg viewBox="0 0 120 36" className="my-2 h-8 w-full overflow-visible">
            <defs>
              <linearGradient id="mobileAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#C4A7E7" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#C4A7E7" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d="M0 32 Q 55 8, 120 14 L 120 36 L 0 36 Z"
              fill="url(#mobileAreaGrad)"
            />
            <path
              d="M0 32 Q 55 8, 120 14"
              fill="none"
              stroke="#DFC5FE"
              strokeWidth="2"
            />
          </svg>
          <p className="font-display text-2xl font-semibold text-white">
            {metrics?.total_questions ?? 0}{" "}
            <span className="text-xs font-normal text-zinc-400">Turns</span>
          </p>
        </div>
      </div>

      {/* HELIOS 3-COLUMN TOP BENTO ROW */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Column 1: Hero Total Metric Card + Afterglow CTA Card */}
        <div className="flex flex-col gap-4 lg:col-span-4">
          {/* Card 1A: Total Interactions / Latency */}
          <div className="hud-card glass-panel afterglow-card flex flex-col justify-between p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-zinc-200">Total Interactions</span>
              <button
                type="button"
                onClick={onRefresh}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 font-mono text-[11px] text-zinc-300 transition hover:border-purple-300/35 hover:text-white"
              >
                <RefreshCw className="h-3 w-3 hud-icon-spin" />
                <span>Sync</span>
              </button>
            </div>

            <div className="mt-5 flex items-baseline gap-3">
              <AnimatedText
                text={`${metrics?.total_questions ?? 0}`}
                as="h2"
                mode="chars"
                className="font-display text-4xl font-bold tracking-tight text-white"
              />
              <span className="font-mono text-xs text-[#DFC5FE]">
                {metrics?.total_conversations ?? 0} sessions
              </span>
            </div>

            <p className="mt-2 font-mono text-[11px] text-zinc-400">
              Avg latency:{" "}
              {metrics?.avg_processing_ms ? `${metrics.avg_processing_ms} ms` : "Awaiting turn"}
            </p>
          </div>

          {/* Card 1B: "Decisions Powered by Voice" (Helios Bottom-Left Afterglow Card + OLED) */}
          <div className="hud-card glass-panel afterglow-card flex flex-1 flex-col items-center justify-between p-5 text-center">
            <div className="space-y-1">
              <h3 className="font-display text-base font-semibold text-white">
                Voice Driven by Cloud AI
              </h3>
              <p className="mx-auto max-w-xs text-xs leading-relaxed text-zinc-400">
                Real-time speech recognition, live search, and 16 kHz expressive PCM feedback.
              </p>
            </div>

            <div className="my-3">
              <RobotOledPreview
                mood={robot?.mood || "IDLE"}
                state={robot?.state || "offline"}
                online={robot?.online ?? false}
                face={robot?.face}
                extra={robot?.extra}
                dance={robot?.dance}
              />
            </div>

            <button
              type="button"
              onClick={() => onNavigate?.("voicelab")}
              className="rounded-full border border-purple-200/20 bg-[#DFC5FE]/85 px-5 py-2 text-xs font-semibold text-[#0B0A10] shadow-[0_8px_28px_-4px_rgba(223,197,254,0.55)] transition hover:bg-[#DFC5FE]"
            >
              Launch Voice Lab
            </button>
          </div>
        </div>

        {/* Column 2: Subsystems List ("Watchlist" Helios Exact Layout) */}
        <div className="hud-card glass-panel flex flex-col justify-between p-5 lg:col-span-4">
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-medium text-white">Subsystems</h3>
              <div className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] p-0.5 text-[11px]">
                {(["all", "active", "offline"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setWatchlistFilter(tab)}
                    className={`rounded-full px-2.5 py-1 capitalize transition ${
                      watchlistFilter === tab
                        ? "bg-[#DFC5FE] font-medium text-[#0B0A10]"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {subsystemRows.map((item) => (
                <div
                  key={item.code}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.04] bg-white/[0.02] px-3 py-2.5 transition hover:border-white/[0.1] hover:bg-white/[0.04]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-[#191724] font-mono text-xs font-semibold text-zinc-200">
                      {item.code}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{item.name}</p>
                      <p className="truncate text-[11px] text-zinc-500">{item.subtitle}</p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-xs font-medium text-zinc-100">{item.metric}</p>
                    <p
                      className={`font-mono text-[11px] ${
                        item.online ? "text-emerald-400" : "text-amber-300"
                      }`}
                    >
                      {item.delta}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-xs text-zinc-400">
            <span>Pipeline Readiness</span>
            <span className="font-mono font-semibold text-[#DFC5FE]">{readinessPct}%</span>
          </div>
        </div>

        {/* Column 3: 2x2 Unit Metrics Bento ("My Portfolio" Helios Exact Layout) */}
        <div className="hud-card glass-panel flex flex-col justify-between p-5 lg:col-span-4">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-medium text-white">Unit Overview</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate?.("monitor")}
                className="rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1 text-xs text-zinc-300 transition hover:text-white"
              >
                See all
              </button>
              <button
                type="button"
                aria-label="Open hardware monitor"
                onClick={() => onNavigate?.("monitor")}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.03] text-zinc-300 transition hover:border-purple-300/35 hover:text-white"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[
              {
                value: formatUptime(health?.uptime_seconds),
                delta: health?.status === "ok" ? "Operational" : "Offline",
                positive: health?.status === "ok",
                code: "CORE",
                unit: "Cloud",
                icon: Sparkles,
                target: "settings" as DashboardSection,
              },
              {
                value: `${wifiPct}%`,
                delta: robot?.wifi_rssi ? `${robot.wifi_rssi} dBm` : robot?.online ? "Connected" : "Standby",
                positive: Boolean(robot?.online),
                code: "WIFI",
                unit: "ESP32",
                icon: Wifi,
                target: "monitor" as DashboardSection,
              },
              {
                value: "16 kHz",
                delta: health?.ffmpeg_available ? "Mono s16le" : "No FFmpeg",
                positive: Boolean(health?.ffmpeg_available),
                code: "AUDIO",
                unit: "I2S PCM",
                icon: AudioWaveform,
                target: "voicelab" as DashboardSection,
              },
              {
                value: `${metrics?.total_conversations ?? 0}`,
                delta: "SQLite Store",
                positive: Boolean(health?.database_ok),
                code: "LOGS",
                unit: "Sessions",
                icon: Database,
                target: "history" as DashboardSection,
              },
            ].map((tile) => (
                <button
                  key={tile.code}
                  type="button"
                  onClick={() => onNavigate?.(tile.target)}
                  className="glass-subpanel flex flex-col justify-between p-3.5 text-left"
                >
                  <div>
                    <p className="font-display text-lg font-semibold text-white">
                      {tile.value}
                    </p>
                    <p
                      className={`mt-0.5 font-mono text-[11px] ${
                        tile.positive ? "text-emerald-400" : "text-zinc-400"
                      }`}
                    >
                      {tile.delta}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                      <AnimatedIcon icon={tile.icon} mode="float" className="h-3.5 w-3.5 text-[#C4A7E7]" />
                      {tile.code}
                    </span>
                    <span className="text-zinc-500">{tile.unit}</span>
                  </div>
                </button>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <AnimatedIcon icon={Cpu} mode="pulse" className="h-3.5 w-3.5 text-[#C4A7E7]" />
              <span>ESP32-S3 · GC9A01A · I2S0</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <AnimatedIcon icon={Globe} mode="spin" className="h-3.5 w-3.5 text-[#C4A7E7]" />
              <span>EN / ML</span>
            </span>
          </div>
        </div>
      </div>

      {/* HELIOS BOTTOM FULL-WIDTH SPLINE AREA CHART ("Portfolio Performance" Exact Layout) */}
      <section className="hud-card glass-panel p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-medium text-white">Neural Activity</h3>
            <p className="text-xs text-zinc-400">
              7-day persisted hardware voice requests & dashboard conversations
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] p-1 text-xs">
            {(
              [
                { id: "both", label: "All" },
                { id: "voice", label: "Voice" },
                { id: "text", label: "Chat" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChartSeries(opt.id)}
                className={`rounded-full px-3 py-1 transition ${
                  chartSeries === opt.id
                    ? "bg-[#DFC5FE] font-medium text-[#0B0A10]"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {analytics && analytics.activity_series.some((d) => d.voice > 0 || d.text > 0) ? (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics.activity_series}>
                <defs>
                  <linearGradient id="plumAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#DFC5FE" stopOpacity={0.34} />
                    <stop offset="100%" stopColor="#DFC5FE" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="indigoAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#A78BFA" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#A78BFA" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="4 4" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="date" stroke="#71717A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} stroke="#71717A" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ stroke: "rgba(223,197,254,0.35)", strokeDasharray: "4 4" }}
                  contentStyle={{
                    backgroundColor: "#14121C",
                    border: "1px solid rgba(223,197,254,0.22)",
                    borderRadius: "14px",
                    color: "#F4F4F5",
                    fontSize: "12px",
                  }}
                />
                {(chartSeries === "both" || chartSeries === "voice") && (
                  <Area
                    type="monotone"
                    dataKey="voice"
                    name="Voice"
                    stroke="#DFC5FE"
                    strokeWidth={2.2}
                    fill="url(#plumAreaGrad)"
                  />
                )}
                {(chartSeries === "both" || chartSeries === "text") && (
                  <Area
                    type="monotone"
                    dataKey="text"
                    name="Text"
                    stroke="#A78BFA"
                    strokeWidth={2}
                    fill="url(#indigoAreaGrad)"
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-white/[0.08] p-4 text-center text-xs text-zinc-400">
            Start a conversation in AI Chat or capture voice in Voice Lab to visualize spline telemetry.
          </div>
        )}
      </section>
    </div>
  );
}
