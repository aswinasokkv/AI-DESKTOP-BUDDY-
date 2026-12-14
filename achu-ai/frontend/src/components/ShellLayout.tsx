import { useState } from "react";
import {
  Activity,
  Bot,
  Cpu,
  History,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Mic,
  Settings,
  Wifi,
  WifiOff,
  X,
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
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "chat", label: "Live AI Chat", icon: MessageSquare },
  { id: "voicelab", label: "Voice Lab", icon: Mic },
  { id: "monitor", label: "Robot Monitor", icon: Cpu },
  { id: "history", label: "History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
];

export function ShellLayout({
  activeSection,
  onSelectSection,
  health,
  robotStatus,
  children,
}: ShellLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const serverOnline = health?.status === "ok" || health?.status === "degraded";
  const robotOnline = robotStatus?.robot.online ?? false;

  const renderNav = (compact = false, onPick?: () => void) => (
    <nav aria-label="Primary Navigation" className="flex flex-col gap-2">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            onClick={() => {
              onSelectSection(item.id);
              onPick?.();
            }}
            aria-current={active ? "page" : undefined}
            className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all duration-300 ease-achu focus:outline-none focus:ring-2 focus:ring-blue-500/50 ${
              compact ? "justify-center xl:justify-start" : "w-full"
            } ${
              active
                ? "border border-blue-500/45 bg-gradient-to-r from-blue-600/25 to-violet-600/20 text-white shadow-[0_0_24px_-6px_rgba(59,130,246,0.55)]"
                : "border border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.04] hover:text-zinc-100"
            }`}
          >
            <Icon
              className={`h-4 w-4 shrink-0 transition-transform duration-300 group-hover:scale-105 ${
                active ? "text-blue-400" : "text-zinc-400"
              }`}
            />
            <span className={compact ? "hidden xl:inline" : "inline"}>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="bento-canvas min-h-screen text-zinc-100">
      {/* Top Floating HUD Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#070912]/75 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="inline-flex rounded-xl border border-white/10 bg-[#121624] p-2 text-zinc-200 hover:bg-[#1A2033] lg:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-500/40 bg-gradient-to-br from-blue-600/25 to-violet-600/25 shadow-[0_0_20px_-6px_rgba(139,92,246,0.7)]">
              <Bot className="h-5 w-5 text-blue-300" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-wide text-white sm:text-base">
                ULTRON AI CONTROL CENTER
              </h1>
              <p className="font-mono text-[11px] text-zinc-400">
                ESP32-C3 Cloud Voice System
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                serverOnline
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/35 bg-rose-500/10 text-rose-300"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Cloud:</span>
              <span>{serverOnline ? "Online" : "Unreachable"}</span>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                robotOnline
                  ? "border-blue-500/40 bg-blue-500/15 text-blue-300"
                  : "border-white/10 bg-[#121624] text-zinc-400"
              }`}
            >
              {robotOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Robot:</span>
              <span>{robotOnline ? "Connected" : "Offline"}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-20 bg-[#06070B]/95 p-4 pt-20 backdrop-blur-2xl lg:hidden">
          {renderNav(false, () => setMobileOpen(false))}
        </div>
      )}

      {/* Main Bento Layout with Sleek Left Rail */}
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[76px_1fr] xl:grid-cols-[224px_1fr]">
        <aside className="hidden lg:block">
          <div className="glass-panel sticky top-20 flex flex-col justify-between p-2.5 xl:p-3.5">
            {renderNav(true)}

            <div className="mt-6 hidden rounded-xl border border-white/[0.08] bg-[#121624]/80 p-3 xl:block">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-400">Active Brain</span>
                <span className="h-2 w-2 rounded-full bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.9)]" />
              </div>
              <p className="mt-1 truncate font-mono text-xs text-violet-300">
                {health?.models.chat || "gemini-3.5-flash-lite"}
              </p>
              <p className="mt-2 font-mono text-[10px] text-zinc-500">
                16 kHz · Mono · s16le PCM
              </p>
            </div>
          </div>
        </aside>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
