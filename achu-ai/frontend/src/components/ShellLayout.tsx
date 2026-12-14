import { useRef, useState } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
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
import { AnimatedIcon } from "./AnimatedIcon";
import type { DashboardSection, HealthResponse, RobotStatusResponse } from "../types";

gsap.registerPlugin(useGSAP);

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
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [quickQuery, setQuickQuery] = useState("");
  const serverOnline = health?.status === "ok" || health?.status === "degraded";
  const robotOnline = robotStatus?.robot.online ?? false;

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.to(".aura-orb-1", {
          x: 42,
          y: 26,
          scale: 1.08,
          duration: 11,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
        gsap.to(".aura-orb-2", {
          x: -36,
          y: -28,
          scale: 1.12,
          duration: 13,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
        gsap.to(".aura-orb-3", {
          x: 24,
          y: -20,
          duration: 9,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
      });
    },
    { scope: shellRef },
  );

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          ".active-nav-icon",
          { scale: 0.78, rotate: -10 },
          { scale: 1, rotate: 0, duration: 0.42, ease: "back.out(2.2)", clearProps: "transform" },
        );
      });
    },
    { scope: shellRef, dependencies: [activeSection] },
  );

  const animateNavIconHover = contextSafe((el: HTMLElement | null) => {
    if (!el) return;
    gsap.fromTo(
      el,
      { scale: 1, rotate: 0 },
      { scale: 1.18, rotate: -6, duration: 0.2, yoyo: true, repeat: 1, ease: "power2.out" },
    );
  });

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
    <div ref={shellRef} className="bento-canvas relative min-h-screen overflow-x-hidden text-zinc-100 sm:p-4 lg:p-6">
      {/* Ambient Drifting Aurora Orbs Behind Frosted Transparent Glass Layers */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="aura-orb-1 absolute -left-24 top-10 h-[380px] w-[380px] rounded-full bg-purple-600/25 blur-[110px]" />
        <div className="aura-orb-2 absolute right-8 top-1/4 h-[420px] w-[420px] rounded-full bg-indigo-500/20 blur-[120px]" />
        <div className="aura-orb-3 absolute bottom-8 left-1/3 h-[340px] w-[340px] rounded-full bg-fuchsia-500/20 blur-[110px]" />
      </div>

      {/* Main Framed Obsidian Glass Shell */}
      <div className="relative z-10 mx-auto flex min-h-screen max-w-[1360px] flex-col gap-4 pb-24 sm:min-h-[calc(100vh-2rem)] sm:flex-row sm:gap-5 sm:pb-0 lg:min-h-[calc(100vh-3rem)]">
        {/* Compact Glass Rail (sm-lg) & Expanded Sidebar (xl+) */}
        <aside className="hidden sm:flex sm:w-[70px] sm:shrink-0 xl:w-[228px]">
          <div className="glass-panel sticky top-6 flex h-[calc(100vh-3rem)] w-full flex-col justify-between px-2.5 py-5 xl:px-4">
            <div>
              {/* Brand Lockup */}
              <button
                type="button"
                onClick={() => onSelectSection("overview")}
                className="mb-7 flex w-full items-center justify-center gap-2.5 px-1 text-left focus:outline-none xl:justify-start"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-purple-200/25 bg-purple-400/20 text-[#E4CEFF] shadow-[0_0_24px_-4px_rgba(192,132,252,0.75)] backdrop-blur-md">
                  <AnimatedIcon icon={Bot} mode="float" className="h-4 w-4" />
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
                      onMouseEnter={(e) =>
                        animateNavIconHover(e.currentTarget.querySelector(".nav-svg-icon"))
                      }
                      onClick={() => onSelectSection(item.id)}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex w-full items-center justify-center gap-3 rounded-full px-3 py-2.5 text-sm font-medium transition-all duration-200 focus:outline-none xl:justify-start ${
                        active
                          ? "nav-pill-active border border-purple-200/30 text-white"
                          : "border border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                      }`}
                    >
                      {active && (
                        <span className="absolute -left-2.5 top-1/2 hidden h-5 w-[3px] -translate-y-1/2 rounded-full bg-[#E9D5FF] shadow-[0_0_14px_#d8b4fe] sm:block xl:-left-4" />
                      )}
                      <Icon
                        className={`nav-svg-icon h-[18px] w-[18px] shrink-0 ${
                          active
                            ? "active-nav-icon text-[#E9D5FF]"
                            : "text-zinc-400 group-hover:text-zinc-100"
                        }`}
                      />
                      <span className="hidden truncate xl:inline">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Bottom Divider + Settings / Hardware Link */}
            <div className="space-y-1.5 border-t border-white/[0.08] pt-4">
              <button
                type="button"
                title="Settings"
                onMouseEnter={(e) =>
                  animateNavIconHover(e.currentTarget.querySelector(".nav-svg-icon"))
                }
                onClick={() => onSelectSection("settings")}
                aria-current={activeSection === "settings" ? "page" : undefined}
                className={`group relative flex w-full items-center justify-center gap-3 rounded-full px-3 py-2.5 text-sm font-medium transition-all duration-200 focus:outline-none xl:justify-start ${
                  activeSection === "settings"
                    ? "nav-pill-active border border-purple-200/30 text-white"
                    : "border border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                }`}
              >
                {activeSection === "settings" && (
                  <span className="absolute -left-2.5 top-1/2 hidden h-5 w-[3px] -translate-y-1/2 rounded-full bg-[#E9D5FF] shadow-[0_0_14px_#d8b4fe] sm:block xl:-left-4" />
                )}
                <Settings
                  className={`nav-svg-icon h-[18px] w-[18px] shrink-0 ${
                    activeSection === "settings"
                      ? "active-nav-icon hud-icon-spin text-[#E9D5FF]"
                      : "text-zinc-400 group-hover:text-zinc-100"
                  }`}
                />
                <span className="hidden truncate xl:inline">Settings</span>
              </button>

              <div className="hidden items-center justify-between rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-[11px] backdrop-blur-md xl:flex">
                <span className="inline-flex items-center gap-1.5 text-zinc-300">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      serverOnline ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-rose-400"
                    }`}
                  />
                  {serverOnline ? "Cloud Ready" : "Offline"}
                </span>
                <span className="font-mono text-[10px] text-zinc-400">
                  {robotOnline ? "ESP32 Live" : "Standby"}
                </span>
              </div>
            </div>
          </div>
        </aside>

        {/* Right Main Frosted Glass Bezel Container */}
        <div className="obsidian-frame min-w-0 flex-1 p-4 sm:p-6">
          {/* Top Greeting & Controls Bar */}
          <header className="mb-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 sm:hidden">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl border border-purple-200/25 bg-purple-400/20 text-[#E4CEFF]">
                    <AnimatedIcon icon={Bot} mode="float" className="h-3.5 w-3.5" />
                  </span>
                  <span className="font-display text-sm font-semibold text-white">Ultron AI</span>
                </div>
                <h1 className="mt-1 font-display text-xl font-semibold tracking-tight text-white sm:mt-0 sm:text-2xl">
                  Welcome, <span className="text-[#DFC5FE]">Commander</span>
                </h1>
                <p className="text-xs text-zinc-400 sm:text-sm">
                  ESP32-C3 voice assistant telemetry & neural cloud controls.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectSection("monitor")}
                  aria-label="Robot telemetry status"
                  title={robotOnline ? "Robot Connected" : "Robot Standby"}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-xl transition ${
                    robotOnline
                      ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-300"
                      : "border-white/[0.1] bg-white/[0.05] text-zinc-300 hover:border-purple-300/35 hover:text-white"
                  }`}
                >
                  <AnimatedIcon
                    icon={robotOnline ? Wifi : WifiOff}
                    mode={robotOnline ? "pulse" : "float"}
                    className="h-4 w-4"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => onSelectSection("settings")}
                  aria-label="Open settings"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.05] text-zinc-300 backdrop-blur-xl transition hover:border-purple-300/35 hover:text-white"
                >
                  <AnimatedIcon icon={Settings} mode="spin" className="h-4 w-4" />
                </button>

                <div className="hidden items-center gap-2.5 rounded-full border border-white/[0.1] bg-white/[0.05] py-1 pl-1.5 pr-3 backdrop-blur-xl sm:flex">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#E4CEFF] to-[#A855F7] text-xs font-bold text-[#0B0A10]">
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

            {/* Sub-header Glass Pill Tabs + Prompt Bar */}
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
                          ? "bg-[#E4CEFF] text-[#0B0A10] shadow-[0_6px_22px_-4px_rgba(223,197,254,0.55)]"
                          : "border border-white/[0.1] bg-white/[0.04] text-zinc-300 backdrop-blur-lg hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleQuickAsk} className="relative w-full md:w-72">
                <span className="pointer-events-none absolute left-3.5 top-2.5 text-[#DFC5FE]">
                  <AnimatedIcon icon={Mic} mode="pulse" className="h-4 w-4" />
                </span>
                <input
                  type="text"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder="Ask Ultron anything..."
                  className="w-full rounded-full border border-white/[0.11] bg-white/[0.05] py-2 pl-10 pr-4 text-xs text-zinc-100 placeholder-zinc-400 backdrop-blur-xl transition focus:border-purple-300/45 focus:bg-white/[0.08] focus:outline-none"
                />
              </form>
            </div>
          </header>

          <main className="min-w-0">{children}</main>
        </div>
      </div>

      {/* Aura Mobile Bottom Glass Dock */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-6 gap-1 rounded-[22px] border border-white/[0.14] bg-[#100D1B]/70 p-1.5 shadow-[0_14px_40px_-8px_rgba(0,0,0,0.9)] backdrop-blur-2xl sm:hidden"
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
                  ? "bg-[#DFC5FE]/20 text-[#E9D5FF] shadow-[inset_0_0_0_1px_rgba(223,197,254,0.32)]"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "active-nav-icon" : ""}`} />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
