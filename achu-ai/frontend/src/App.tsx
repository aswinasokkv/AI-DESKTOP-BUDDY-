import { useCallback, useEffect, useState } from "react";
import { ShellLayout } from "./components/ShellLayout";
import { HistoryPage } from "./pages/HistoryPage";
import { LiveChatPage } from "./pages/LiveChatPage";
import { OverviewPage } from "./pages/OverviewPage";
import { RobotMonitorPage } from "./pages/RobotMonitorPage";
import { SettingsPage } from "./pages/SettingsPage";
import { VoiceLabPage } from "./pages/VoiceLabPage";
import { api } from "./services/api";
import type {
  AnalyticsResponse,
  DashboardSection,
  HealthResponse,
  RobotStatusResponse,
  RuntimeSettingsResponse,
} from "./types";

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
          : "Unable to reach ULTRON AI cloud backend. Check VITE_API_BASE_URL and server status."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshTelemetry();
    const timer = window.setInterval(() => {
      void refreshTelemetry();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [refreshTelemetry]);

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
    </ShellLayout>
  );
}

export default App;
