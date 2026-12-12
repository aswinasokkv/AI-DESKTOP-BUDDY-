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
  { id: "history", label: "Conversation History", icon: History },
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

  const renderNav = (onPick?: () => void) => (
    <nav aria-label="Primary Navigation" className="flex flex-col gap-1.5">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onSelectSection(item.id);
              onPick?.();
            }}
            aria-current={active ? "page" : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all duration-300 ease-achu focus:outline-none focus:ring-2 focus:ring-blue-500/50 ${
              active
                ? "border border-blue-500/40 bg-blue-600/20 text-white shadow-sm"
                : "border border-transparent text-zinc-400 hover:border-white/10 hover:bg-[#1F1F1F] hover:text-zinc-100"
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${active ? "text-blue-400" : "text-zinc-400"}`} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#000000] text-zinc-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#000000]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="inline-flex rounded-xl border border-white/10 bg-[#181818] p-2 text-zinc-200 hover:bg-[#272727] lg:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-500/40 bg-blue-600/15">
              <Bot className="h-5 w-5 text-blue-400" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-wide text-white sm:text-base">
                ULTRON AI CONTROL CENTER
              </h1>
              <p className="font-mono text-[11px] text-zinc-400">
                ESP32-C3 Cloud Voice Platform
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                serverOnline
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-300"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Cloud:</span>
              <span>{serverOnline ? "Online" : "Unreachable"}</span>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                robotOnline
                  ? "border-blue-500/35 bg-blue-500/10 text-blue-300"
                  : "border-zinc-700 bg-[#181818] text-zinc-400"
              }`}
            >
              {robotOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Robot:</span>
              <span>{robotOnline ? "Connected" : "Offline"}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile full-height navigation panel */}
      {mobileOpen && (
        <div className="fixed inset-0 z-20 bg-[#000000]/95 p-4 pt-20 backdrop-blur-xl lg:hidden">
          {renderNav(() => setMobileOpen(false))}
        </div>
      )}

      {/* Main layout */}
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[240px_1fr]">
        <aside className="hidden lg:block">
          <div className="glass-panel sticky top-20 p-3">
            {renderNav()}
            <div className="mt-4 rounded-xl border border-white/10 bg-[#1F1F1F]/70 p-3">
              <p className="text-xs font-medium text-zinc-300">Pipeline Audio Format</p>
              <p className="mt-1 font-mono text-[11px] text-zinc-400">
                16,000 Hz · Mono · s16le PCM
              </p>
              <p className="mt-2 text-xs font-medium text-zinc-300">Active Chat Model</p>
              <p className="mt-0.5 font-mono text-[11px] text-violet-300">
                {health?.models.chat || "gpt-4.1-mini"}
              </p>
            </div>
          </div>
        </aside>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
