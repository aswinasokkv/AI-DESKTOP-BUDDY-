import { useState } from "react";
import {
  AudioWaveform,
  Bot,
  Cpu,
  FolderKanban,
  Home,
  MessageSquare,
  Mic,
  Settings,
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

const PRIMARY_NAV: Array<{
  id: DashboardSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Dashboard", shortLabel: "Home", icon: Home },
  { id: "chat", label: "AI Chat", shortLabel: "Chat", icon: MessageSquare },
  { id: "voicelab", label: "Voice Lab", shortLabel: "Voice", icon: AudioWaveform },
  { id: "monitor", label: "Hardware", shortLabel: "Unit", icon: Cpu },
  { id: "history", label: "Archive", shortLabel: "Logs", icon: FolderKanban },
];

const ALL_NAV = [
  ...PRIMARY_NAV,
  { id: "settings" as DashboardSection, label: "Settings", shortLabel: "Config", icon: Settings },
];

export function ShellLayout({
  activeSection,
  onSelectSection,
  health,
  robotStatus,
  children,
}: ShellLayoutProps) {
  const [quickQuery, setQuickQuery] = useState("");
  const serverOnline = health?.status === "ok" || health?.status === "degraded";
  const robotOnline = robotStatus?.robot.online ?? false;

  const handleQuickAsk = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (q) {
      window.sessionStorage.setItem("ultron_quick_prompt", q);
      setQuickQuery("");
    }
    onSelectSection("chat");
  };

  return (
    <div className="bento-canvas min-h-screen text-zinc-100 sm:p-4 lg:p-6">
      {/* Main Framed Obsidian Shell (Helios x Iconsax Aesthetic) */}
      <div className="mx-auto flex min-h-screen max-w-[1360px] flex-col gap-4 pb-24 sm:min-h-[calc(100vh-2rem)] sm:flex-row sm:gap-5 sm:pb-0 lg:min-h-[calc(100vh-3rem)]">
        {/* Compact Floating Pill Rail (md -> lg) & Expanded Helios/Iconsax Sidebar (xl+) */}
        <aside className="hidden sm:flex sm:w-[70px] sm:shrink-0 xl:w-[228px]">
          <div className="glass-panel sticky top-6 flex h-[calc(100vh-3rem)] w-full flex-col justify-between px-2.5 py-5 xl:px-4">
            <div>
              {/* Brand Lockup */}
              <button
                type="button"
                onClick={() => onSelectSection("overview")}
                className="mb-7 flex w-full items-center justify-center gap-2.5 px-1 text-left focus:outline-none xl:justify-start"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-purple-300/25 bg-purple-400/15 text-purple-200 shadow-[0_0_20px_-6px_rgba(192,132,252,0.7)]">
                  <Bot className="h-4 w-4" />
                </span>
                <span className="hidden font-display text-base font-semibold tracking-tight text-white xl:inline">
                  Ultron AI
                </span>
              </button>

              {/* Primary Navigation */}
              <nav aria-label="Primary Navigation" className="space-y-1.5">
                {PRIMARY_NAV.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => onSelectSection(item.id)}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex w-full items-center justify-center gap-3 rounded-full px-3 py-2.5 text-sm font-medium transition-all duration-200 focus:outline-none xl:justify-start ${
                        active
                          ? "nav-pill-active border border-purple-300/25 text-white"
                          : "border border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                      }`}
                    >
                      {active && (
                        <span className="absolute -left-2.5 top-1/2 hidden h-5 w-[3px] -translate-y-1/2 rounded-full bg-purple-300 shadow-[0_0_12px_#d8b4fe] sm:block xl:-left-4" />
                      )}
                      <Icon
                        className={`h-[18px] w-[18px] shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                          active ? "text-purple-200" : "text-zinc-400 group-hover:text-zinc-200"
                        }`}
                      />
                      <span className="hidden truncate xl:inline">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Bottom Divider + Settings / Hardware Link */}
            <div className="space-y-1.5 border-t border-white/[0.06] pt-4">
              <button
                type="button"
                title="Settings"
                onClick={() => onSelectSection("settings")}
                aria-current={activeSection === "settings" ? "page" : undefined}
                className={`group relative flex w-full items-center justify-center gap-3 rounded-full px-3 py-2.5 text-sm font-medium transition-all duration-200 focus:outline-none xl:justify-start ${
                  activeSection === "settings"
                    ? "nav-pill-active border border-purple-300/25 text-white"
                    : "border border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                }`}
              >
                {activeSection === "settings" && (
                  <span className="absolute -left-2.5 top-1/2 hidden h-5 w-[3px] -translate-y-1/2 rounded-full bg-purple-300 shadow-[0_0_12px_#d8b4fe] sm:block xl:-left-4" />
                )}
                <Settings
                  className={`h-[18px] w-[18px] shrink-0 ${
                    activeSection === "settings" ? "text-purple-200" : "text-zinc-400"
                  }`}
                />
                <span className="hidden truncate xl:inline">Settings</span>
              </button>

              <div className="hidden items-center justify-between rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px] xl:flex">
                <span className="inline-flex items-center gap-1.5 text-zinc-400">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      serverOnline ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-rose-400"
                    }`}
                  />
                  {serverOnline ? "Cloud Ready" : "Offline"}
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {robotOnline ? "ESP32 Live" : "Standby"}
                </span>
              </div>
            </div>
          </div>
        </aside>

        {/* Right Main Bezel Container */}
        <div className="obsidian-frame min-w-0 flex-1 p-4 sm:p-6">
          {/* Top Greeting & Controls Bar (Helios Desktop + Aura Mobile) */}
          <header className="mb-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Left Greeting / Identity */}
              <div className="min-w-0">
                <div className="flex items-center gap-2 sm:hidden">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl border border-purple-300/25 bg-purple-400/15 text-purple-200">
                    <Bot className="h-3.5 w-3.5" />
                  </span>
                  <span className="font-display text-sm font-semibold text-white">Ultron AI</span>
                </div>
                <h1 className="mt-1 font-display text-xl font-semibold tracking-tight text-white sm:mt-0 sm:text-2xl">
                  Welcome, <span className="text-[#C4A7E7]">Commander</span>
                </h1>
                <p className="text-xs text-zinc-400 sm:text-sm">
                  ESP32-C3 voice assistant telemetry & neural cloud controls.
                </p>
              </div>

              {/* Right Circular Status & Profile Controls */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectSection("monitor")}
                  aria-label="Robot telemetry status"
                  title={robotOnline ? "Robot Connected" : "Robot Standby"}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
                    robotOnline
                      ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-300"
                      : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white"
                  }`}
                >
                  {robotOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => onSelectSection("settings")}
                  aria-label="Open settings"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.03] text-zinc-400 transition hover:border-purple-300/30 hover:text-white"
                >
                  <Settings className="h-4 w-4" />
                </button>

                <div className="hidden items-center gap-2.5 rounded-full border border-white/[0.08] bg-white/[0.03] py-1 pl-1.5 pr-3 sm:flex">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#DFC5FE] to-[#9333EA] text-xs font-bold text-[#0B0A10]">
                    U
                  </span>
                  <div className="leading-tight">
                    <p className="text-xs font-medium text-white">
                      {robotStatus?.robot.device_id || "ultron-esp32-01"}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-400">
                      {serverOnline ? "Cloud Online" : "Unreachable"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Sub-header Pill Tabs + Prompt Bar (Helios & Aura Mobile Exact Pattern) */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 md:pb-0">
                {ALL_NAV.map((tab) => {
                  const active = activeSection === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onSelectSection(tab.id)}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 ${
                        active
                          ? "bg-[#DFC5FE] text-[#0B0A10] shadow-[0_4px_18px_-4px_rgba(223,197,254,0.5)]"
                          : "border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:text-white"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleQuickAsk} className="relative w-full md:w-72">
                <Mic className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-purple-300/80" />
                <input
                  type="text"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder="Ask Ultron anything..."
                  className="w-full rounded-full border border-white/[0.08] bg-white/[0.03] py-2 pl-10 pr-4 text-xs text-zinc-100 placeholder-zinc-400 transition focus:border-purple-300/40 focus:bg-[#13111C] focus:outline-none"
                />
              </form>
            </div>
          </header>

          <main className="min-w-0">{children}</main>
        </div>
      </div>

      {/* Aura Mobile Bottom Pill Dock (Phones < 640px) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-6 gap-1 rounded-[22px] border border-white/[0.1] bg-[#0D0C14]/90 p-1.5 shadow-[0_14px_40px_-8px_rgba(0,0,0,0.95)] backdrop-blur-2xl sm:hidden"
      >
        {ALL_NAV.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-medium transition-all duration-200 ${
                active
                  ? "bg-[#DFC5FE]/15 text-[#DFC5FE] shadow-[inset_0_0_0_1px_rgba(223,197,254,0.28)]"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
