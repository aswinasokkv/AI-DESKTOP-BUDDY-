import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ShellLayout } from "./components/ShellLayout";
import { OverviewPage } from "./pages/OverviewPage";
import { api } from "./services/api";
import type {
  AnalyticsResponse,
  BootstrapResponse,
  DashboardSection,
  HealthResponse,
  RobotStatusResponse,
  RuntimeSettingsResponse,
} from "./types";

const LiveChatPage = lazy(() =>
  import("./pages/LiveChatPage").then((m) => ({ default: m.LiveChatPage }))
);
const VoiceLabPage = lazy(() =>
  import("./pages/VoiceLabPage").then((m) => ({ default: m.VoiceLabPage }))
);
const RobotMonitorPage = lazy(() =>
  import("./pages/RobotMonitorPage").then((m) => ({ default: m.RobotMonitorPage }))
);
const HistoryPage = lazy(() =>
  import("./pages/HistoryPage").then((m) => ({ default: m.HistoryPage }))
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);

const BOOTSTRAP_CACHE_KEY = "ultron_bootstrap_cache_v1";

function loadCachedBootstrap(): BootstrapResponse | null {
  try {
    const raw = window.localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as BootstrapResponse;
  } catch {
    return null;
  }
}

function SectionSkeleton() {
  return (
    <div className="space-y-4">
      <div className="glass-panel h-24 animate-pulse bg-[#181818]" />
      <div className="glass-panel h-72 animate-pulse bg-[#181818]" />
    </div>
  );
}

function initialSessionId(): string {
  const existing = window.localStorage.getItem("achu_active_session");
  if (existing) return existing;
  const fresh = `web-${Date.now().toString(36)}`;
  window.localStorage.setItem("achu_active_session", fresh);
  return fresh;
}

export function App() {
  const [cached] = useState<BootstrapResponse | null>(() => loadCachedBootstrap());
  const [section, setSection] = useState<DashboardSection>("overview");
  const [activeSessionId, setActiveSessionId] = useState<string>(initialSessionId);

  const [health, setHealth] = useState<HealthResponse | null>(() => cached?.health ?? null);
  const [robotStatus, setRobotStatus] = useState<RobotStatusResponse | null>(
    () => cached?.robot_status ?? null
  );
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(
    () => cached?.analytics ?? null
  );
  const [settings, setSettings] = useState<RuntimeSettingsResponse | null>(
    () => cached?.settings ?? null
  );
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);

  const refreshTelemetry = useCallback(async () => {
    setError(null);
    try {
      const bundle = await api.getBootstrap();
      setHealth(bundle.health);
      setRobotStatus(bundle.robot_status);
      setAnalytics(bundle.analytics);
      setSettings(bundle.settings);
      try {
        window.localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(bundle));
      } catch {
        // ignore storage quota errors
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reach ULTRON AI cloud backend. If Render free tier is waking up, wait 20 seconds and retry."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshTelemetry();

    // Adaptive polling: single lightweight /api/dashboard/bootstrap request
    const intervalMs = section === "monitor" || section === "overview" ? 5000 : 12000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshTelemetry();
      }
    }, intervalMs);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshTelemetry();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Real-time Server-Sent Events stream when connecting directly to FastAPI / Vite proxy
    const rawBase = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
    const useSse =
      Boolean(rawBase) ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "localhost";
    let evtSource: EventSource | null = null;
    if (useSse && typeof EventSource !== "undefined") {
      evtSource = new EventSource(`${rawBase}/api/robot/events`);
      evtSource.onmessage = () => {
        void refreshTelemetry();
      };
    }

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      evtSource?.close();
    };
  }, [refreshTelemetry, section]);

  const handleSessionChange = (nextSessionId: string) => {
    setActiveSessionId(nextSessionId);
    window.localStorage.setItem("achu_active_session", nextSessionId);
  };

  return (
    <ShellLayout
      activeSection={section}
      onSelectSection={setSection}
      health={health}
      robotStatus={robotStatus}
    >
      {section === "overview" && (
        <OverviewPage
          health={health}
          robotStatus={robotStatus}
          analytics={analytics}
          loading={loading}
          error={error}
          onRefresh={() => void refreshTelemetry()}
          onNavigate={setSection}
        />
      )}

      <Suspense fallback={<SectionSkeleton />}>
        {section === "chat" && (
          <LiveChatPage
            activeSessionId={activeSessionId}
            onSessionChange={handleSessionChange}
            onActivityCompleted={() => void refreshTelemetry()}
          />
        )}

        {section === "voicelab" && (
          <VoiceLabPage
            settings={settings}
            onActivityCompleted={() => void refreshTelemetry()}
          />
        )}

        {section === "monitor" && (
          <RobotMonitorPage
            robotStatus={robotStatus}
            onRefresh={() => void refreshTelemetry()}
          />
        )}

        {section === "history" && (
          <HistoryPage
            onOpenInChat={(sessionId) => {
              handleSessionChange(sessionId);
              setSection("chat");
            }}
            onActivityChanged={() => void refreshTelemetry()}
          />
        )}

        {section === "settings" && (
          <SettingsPage
            settings={settings}
            onSettingsUpdated={(next) => {
              setSettings(next);
              void refreshTelemetry();
            }}
          />
        )}
      </Suspense>
    </ShellLayout>
  );
}

export default App;
