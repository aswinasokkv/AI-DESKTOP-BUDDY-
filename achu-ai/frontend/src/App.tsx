import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ShellLayout } from "./components/ShellLayout";
import { OverviewPage } from "./pages/OverviewPage";
import { api } from "./services/api";
import type {
  AnalyticsResponse,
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
  const [section, setSection] = useState<DashboardSection>("overview");
  const [activeSessionId, setActiveSessionId] = useState<string>(initialSessionId);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [robotStatus, setRobotStatus] = useState<RobotStatusResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [settings, setSettings] = useState<RuntimeSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshTelemetry = useCallback(async () => {
    setError(null);
    try {
      const [h, r, a, s] = await Promise.all([
        api.getHealth(),
        api.getRobotStatus(),
        api.getAnalytics(),
        api.getSettings(),
      ]);
      setHealth(h);
      setRobotStatus(r);
      setAnalytics(a);
      setSettings(s);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reach ULTRON AI cloud backend. Check BACKEND_URL or VITE_API_BASE_URL."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshTelemetry();

    // Adaptive polling: faster when actively viewing Monitor/Overview, paused when tab hidden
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
