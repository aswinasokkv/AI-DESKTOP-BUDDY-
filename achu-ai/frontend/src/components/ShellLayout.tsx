import {
  Activity,
  AudioWaveform,
  Compass,
  Cpu,
  Database,
  Radar,
  SlidersHorizontal,
  Sparkles,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { DashboardSection, HealthResponse, RobotStatusResponse } from "../types";

interface ShellLayoutProps {
  activeSection: DashboardSection;
  onSelectSection: (section: DashboardSection) => void;
  health: HealthResponse | null;
  robotStatus: RobotStatusResponse | null;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: DashboardSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Command Hub", shortLabel: "Hub", icon: Compass },
  { id: "chat", label: "Neural Chat", shortLabel: "Chat", icon: Sparkles },
  { id: "voicelab", label: "Voice Synth", shortLabel: "Synth", icon: AudioWaveform },
  { id: "monitor", label: "Unit Telemetry", shortLabel: "Unit", icon: Radar },
  { id: "history", label: "Memory Logs", shortLabel: "Logs", icon: Database },
  { id: "settings", label: "System Config", shortLabel: "Config", icon: SlidersHorizontal },
];

export function ShellLayout({
  activeSection,
  onSelectSection,
  health,
  robotStatus,
  children,
}: ShellLayoutProps) {
  const serverOnline = health?.status === "ok" || health?.status === "degraded";
  const robotOnline = robotStatus?.robot.online ?? false;

  const renderDesktopNav = () => (
    <nav aria-label="Primary Navigation" className="flex flex-col gap-1.5">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            onClick={() => onSelectSection(item.id)}
            aria-current={active ? "page" : undefined}
            className={`group flex items-center justify-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all duration-300 ease-achu focus:outline-none focus:ring-2 focus:ring-violet-500/50 xl:justify-start ${
              active
                ? "border border-violet-400/40 bg-gradient-to-r from-blue-600/25 via-indigo-600/20 to-violet-600/25 text-white shadow-[0_0_24px_-6px_rgba(124,58,237,0.6)]"
                : "border border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.04] hover:text-zinc-100"
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-all duration-300 ${
                active
                  ? "border-violet-400/40 bg-violet-500/20 text-violet-200 shadow-[0_0_12px_rgba(139,92,246,0.5)]"
                  : "border-white/[0.06] bg-white/[0.03] text-zinc-400 group-hover:border-white/15 group-hover:text-zinc-200"
              }`}
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="hidden truncate xl:inline">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="bento-canvas min-h-screen text-zinc-100">
      {/* Top Floating HUD Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#070912]/80 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3.5 py-2.5 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-400/40 bg-gradient-to-br from-blue-600/25 to-violet-600/30 shadow-[0_0_22px_-6px_rgba(139,92,246,0.75)]">
              <Cpu className="h-5 w-5 text-violet-200" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold tracking-wider text-white sm:text-base">
                ULTRON SYSTEM
              </h1>
              <p className="truncate font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400 sm:text-[11px]">
                ESP32-C3 Neural Voice Grid
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:px-3 sm:text-xs ${
                serverOnline
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/35 bg-rose-500/10 text-rose-300"
              }`}
            >
              <Activity className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Core:</span>
              <span>{serverOnline ? "Online" : "Offline"}</span>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:px-3 sm:text-xs ${
                robotOnline
                  ? "border-violet-400/40 bg-violet-500/15 text-violet-200"
                  : "border-white/10 bg-[#121624] text-zinc-400"
              }`}
            >
              {robotOnline ? (
                <Wifi className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">Unit:</span>
              <span>{robotOnline ? "Linked" : "Standby"}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Bento Layout with Sleek Left Rail */}
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-5 px-3.5 pb-24 pt-4 sm:px-6 sm:pt-6 lg:grid-cols-[78px_1fr] lg:pb-8 xl:grid-cols-[232px_1fr]">
        <aside className="hidden lg:block">
          <div className="glass-panel sticky top-20 flex flex-col justify-between p-2.5 xl:p-3.5">
            {renderDesktopNav()}

            <div className="mt-6 hidden rounded-xl border border-white/[0.08] bg-[#121625]/90 p-3 xl:block">
              <div className="flex items-center justify-between">
                <span className="hud-kicker">Neural Core</span>
                <span className="h-2 w-2 rounded-full bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.9)]" />
              </div>
              <p className="mt-1.5 truncate font-mono text-xs text-violet-200">
                {health?.models.chat || "gemini-3.5-flash-lite"}
              </p>
              <p className="mt-1.5 font-mono text-[10px] text-zinc-500">
                16 kHz · Mono · s16le PCM
              </p>
            </div>
          </div>
        </aside>

        <main className="min-w-0">{children}</main>
      </div>

      {/* Sleek Mobile Bottom Floating HUD Dock */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-6 gap-1 rounded-2xl border border-white/[0.12] bg-[#0B0E18]/90 p-1.5 shadow-[0_14px_40px_-8px_rgba(0,0,0,0.92)] backdrop-blur-2xl lg:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-medium transition-all duration-200 ${
                active
                  ? "border border-violet-400/40 bg-gradient-to-b from-blue-600/30 to-violet-600/30 text-white shadow-[0_0_18px_-4px_rgba(139,92,246,0.65)]"
                  : "border border-transparent text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "text-violet-200" : "text-zinc-400"}`} />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
