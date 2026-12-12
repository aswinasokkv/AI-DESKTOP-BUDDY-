import {
  Activity,
  Clock,
  Cpu,
  MessageCircle,
  Radio,
  Server,
  Sparkles,
  Wifi,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RobotOledPreview } from "../components/RobotOledPreview";
import type { AnalyticsResponse, HealthResponse, RobotStatusResponse } from "../types";

interface OverviewPageProps {
  health: HealthResponse | null;
  robotStatus: RobotStatusResponse | null;
  analytics: AnalyticsResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "No interaction yet";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleString();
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

export function OverviewPage({
  health,
  robotStatus,
  analytics,
  loading,
  error,
  onRefresh,
}: OverviewPageProps) {
  const robot = robotStatus?.robot;
  const metrics = robotStatus?.metrics;

  if (loading && !robotStatus) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="glass-panel h-28 animate-pulse bg-[#181818]" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="glass-panel h-72 animate-pulse bg-[#181818]" />
          <div className="glass-panel h-72 animate-pulse bg-[#181818]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-white">System Overview</h2>
          <p className="text-sm text-zinc-400">
            Live telemetry from the cloud backend and your ESP32-C3 ULTRON AI robot.
          </p>
        </div>
        <button type="button" onClick={onRefresh} className="btn-secondary">
          Refresh Telemetry
        </button>
      </div>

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
          No AI provider API key is configured on the backend server yet. Set GEMINI_API_KEY (or OPENAI_API_KEY) in your backend / Vercel environment variables and redeploy.
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-panel p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Robot Connection</span>
            <Radio className={`h-4 w-4 ${robot?.online ? "text-blue-400" : "text-zinc-500"}`} />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white">
            {robot?.online ? "Connected" : "Offline"}
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-400">
            State: {(robot?.state || "offline").toUpperCase()} · {robot?.device_id || "ultron-esp32-01"}
          </p>
        </div>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Cloud Server</span>
            <Server className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white">
            {health?.status === "ok" ? "Operational" : health?.status === "degraded" ? "Degraded" : "Offline"}
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-400">
            Uptime: {formatUptime(health?.uptime_seconds)} · FFmpeg: {health?.ffmpeg_available ? "Ready" : "Missing"}
          </p>
        </div>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Total Questions</span>
            <MessageCircle className="h-4 w-4 text-violet-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white">
            {metrics?.total_questions ?? 0}
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-400">
            {metrics?.total_conversations ?? 0} persistent sessions
          </p>
        </div>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>AI Processing Time</span>
            <Clock className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white">
            {metrics?.avg_processing_ms !== null && metrics?.avg_processing_ms !== undefined
              ? `${metrics.avg_processing_ms} ms`
              : "No data"}
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-400">
            Last turn: {metrics?.last_processing_ms ? `${metrics.last_processing_ms} ms` : "Pending"}
          </p>
        </div>
      </div>

      {/* Status + OLED Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="glass-panel p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-medium text-white">Device & Interaction Telemetry</h3>
            <span className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 font-mono text-xs text-violet-300">
              Mood: {robot?.mood || "IDLE"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="glass-subpanel flex items-center gap-3 p-3">
              <Wifi className="h-5 w-5 shrink-0 text-blue-400" />
              <div>
                <p className="text-xs text-zinc-400">Wi-Fi Signal & IP</p>
                <p className="font-mono text-sm text-white">
                  {robot?.wifi_rssi !== null && robot?.wifi_rssi !== undefined
                    ? `${robot.wifi_rssi} dBm`
                    : "Not reported"}
                  {robot?.ip_address ? ` · ${robot.ip_address}` : ""}
                </p>
              </div>
            </div>

            <div className="glass-subpanel flex items-center gap-3 p-3">
              <Cpu className="h-5 w-5 shrink-0 text-violet-400" />
              <div>
                <p className="text-xs text-zinc-400">Current Operating State</p>
                <p className="font-mono text-sm text-white">
                  {(robot?.state || "offline").toUpperCase()}
                </p>
              </div>
            </div>

            <div className="glass-subpanel flex items-center gap-3 p-3">
              <Activity className="h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <p className="text-xs text-zinc-400">Last Interaction</p>
                <p className="text-sm text-white">{formatTimestamp(robot?.last_interaction)}</p>
              </div>
            </div>

            <div className="glass-subpanel flex items-center gap-3 p-3">
              <Sparkles className="h-5 w-5 shrink-0 text-sky-400" />
              <div>
                <p className="text-xs text-zinc-400">Active AI Stack</p>
                <p className="font-mono text-xs text-zinc-200">
                  {health?.models.stt} → {health?.models.chat} → {health?.models.tts}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="glass-panel p-5">
          <RobotOledPreview
            mood={robot?.mood || "IDLE"}
            state={robot?.state || "offline"}
            online={robot?.online ?? false}
          />
        </div>
      </div>

      {/* Recharts Analytics */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="glass-panel p-5">
          <div className="mb-4">
            <h3 className="text-base font-medium text-white">AI Latency Breakdown (ms)</h3>
            <p className="text-xs text-zinc-400">
              Measured end to end response duration across recent interactions.
            </p>
          </div>
          {analytics && analytics.latency_history.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analytics.latency_history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272A" />
                  <XAxis dataKey="label" stroke="#A1A1AA" fontSize={12} />
                  <YAxis stroke="#A1A1AA" fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#18181B",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: "12px",
                      color: "#F4F4F5",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total_ms"
                    name="Total ms"
                    stroke="#3B82F6"
                    fill="#3B82F6"
                    fillOpacity={0.22}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="llm_ms"
                    name="LLM ms"
                    stroke="#8B5CF6"
                    fill="#8B5CF6"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-white/10 text-sm text-zinc-400">
              Send a chat or voice query to record real latency metrics.
            </div>
          )}
        </div>

        <div className="glass-panel p-5">
          <div className="mb-4">
            <h3 className="text-base font-medium text-white">7 Day Interaction Volume</h3>
            <p className="text-xs text-zinc-400">
              Voice robot requests vs dashboard text prompts stored in SQLite.
            </p>
          </div>
          {analytics && analytics.activity_series.some((d) => d.voice > 0 || d.text > 0) ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.activity_series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272A" />
                  <XAxis dataKey="date" stroke="#A1A1AA" fontSize={12} />
                  <YAxis allowDecimals={false} stroke="#A1A1AA" fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#18181B",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: "12px",
                      color: "#F4F4F5",
                    }}
                  />
                  <Bar dataKey="voice" name="Voice" fill="#3B82F6" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="text" name="Text" fill="#8B5CF6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-white/10 text-sm text-zinc-400">
              No voice or text conversations recorded in the last 7 days.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
