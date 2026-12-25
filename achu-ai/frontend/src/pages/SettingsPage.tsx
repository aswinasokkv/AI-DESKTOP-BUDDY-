import { useEffect, useRef, useState } from "react";
import { CheckCircle2, KeyRound, RefreshCw, Save, ShieldCheck } from "lucide-react";
import { AnimatedIcon } from "../components/AnimatedIcon";
import { AnimatedText } from "../components/AnimatedText";
import { useSectionMotion } from "../hooks/useSectionMotion";
import { api } from "../services/api";
import type { RuntimeSettingsResponse } from "../types";

interface SettingsPageProps {
  settings: RuntimeSettingsResponse | null;
  onSettingsUpdated: (next: RuntimeSettingsResponse) => void;
}

export function SettingsPage({ settings, onSettingsUpdated }: SettingsPageProps) {
  const pageRef = useRef<HTMLFormElement | null>(null);
  useSectionMotion(pageRef, []);

  const [sttModel, setSttModel] = useState("gpt-4o-mini-transcribe");
  const [chatModel, setChatModel] = useState("gpt-4.1-mini");
  const [ttsModel, setTtsModel] = useState("gpt-4o-mini-tts");
  const [ttsVoice, setTtsVoice] = useState("alloy");
  const [ttsInstructions, setTtsInstructions] = useState("");
  const [maxAnswerWords, setMaxAnswerWords] = useState(75);
  const [memoryWindow, setMemoryWindow] = useState(12);
  const [newDeviceToken, setNewDeviceToken] = useState("");
  const [dashboardToken, setDashboardToken] = useState(
    () => window.sessionStorage.getItem("achu_dashboard_token") || "",
  );

  const [saving, setSaving] = useState(false);
  const [resettingKeys, setResettingKeys] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleResetElevenLabsPool = async () => {
    setResettingKeys(true);
    setError(null);
    setSavedBanner(null);
    try {
      const updated = await api.resetElevenLabsPool();
      onSettingsUpdated(updated);
      setSavedBanner("ElevenLabs API key cooldowns reset — all keys ready for failover.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset ElevenLabs key pool.");
    } finally {
      setResettingKeys(false);
    }
  };

  useEffect(() => {
    if (!settings) return;
    setSttModel(settings.stt_model);
    setChatModel(settings.chat_model);
    setTtsModel(settings.tts_model);
    setTtsVoice(settings.tts_voice);
    setTtsInstructions(settings.tts_instructions);
    setMaxAnswerWords(settings.max_answer_words);
    setMemoryWindow(settings.memory_window);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedBanner(null);
    setError(null);

    if (dashboardToken.trim()) {
      window.sessionStorage.setItem("achu_dashboard_token", dashboardToken.trim());
    } else {
      window.sessionStorage.removeItem("achu_dashboard_token");
    }

    try {
      const updated = await api.updateSettings({
        stt_model: sttModel,
        chat_model: chatModel,
        tts_model: ttsModel,
        tts_voice: ttsVoice,
        tts_instructions: ttsInstructions,
        max_answer_words: maxAnswerWords,
        memory_window: memoryWindow,
        new_device_auth_token: newDeviceToken.trim() ? newDeviceToken.trim() : undefined,
      });
      setNewDeviceToken("");
      onSettingsUpdated(updated);
      setSavedBanner("Settings saved to cloud backend.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form ref={pageRef} onSubmit={handleSave} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <AnimatedText
            text="Settings"
            as="h2"
            mode="words"
            className="font-display text-xl font-semibold text-white"
          />
          <p className="text-xs text-zinc-400 sm:text-sm">
            Configure cloud AI models, voice persona, memory window, and device authentication.
          </p>
        </div>
        <button type="submit" disabled={saving} className="btn-primary w-full sm:w-auto">
          <Save className="h-4 w-4" />
          <span>{saving ? "Saving..." : "Save Settings"}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 sm:text-sm"
        >
          {error}
        </div>
      )}

      {savedBanner && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 sm:text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* AI Model Pipeline */}
        <div className="hud-card glass-panel space-y-4 p-5">
          <h3 className="text-base font-medium text-white">AI Model Pipeline</h3>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              AI Conversation Model
            </label>
            <select
              value={chatModel}
              onChange={(e) => setChatModel(e.target.value)}
              className="input-field"
            >
              {(settings?.options.chat_models || ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini"]).map(
                (m) => (
                  <option key={m} value={m} className="bg-[#111017]">
                    {m}
                  </option>
                ),
              )}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Speech-to-Text Model
            </label>
            <select
              value={sttModel}
              onChange={(e) => setSttModel(e.target.value)}
              className="input-field"
            >
              {(
                settings?.options.stt_models || [
                  "gpt-4o-mini-transcribe",
                  "gpt-4o-transcribe",
                  "whisper-1",
                ]
              ).map((m) => (
                <option key={m} value={m} className="bg-[#111017]">
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Text-to-Speech Model
              </label>
              <select
                value={ttsModel}
                onChange={(e) => setTtsModel(e.target.value)}
                className="input-field"
              >
                {(settings?.options.tts_models || ["gpt-4o-mini-tts", "tts-1", "tts-1-hd"]).map(
                  (m) => (
                    <option key={m} value={m} className="bg-[#111017]">
                      {m}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Voice Selection
              </label>
              <select
                value={ttsVoice}
                onChange={(e) => setTtsVoice(e.target.value)}
                className="input-field"
              >
                {(settings?.options.tts_voices || ["alloy", "nova", "coral", "verse"]).map((v) => (
                  <option key={v} value={v} className="bg-[#111017]">
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Voice Tone Instructions
            </label>
            <textarea
              rows={2}
              value={ttsInstructions}
              onChange={(e) => setTtsInstructions(e.target.value)}
              className="input-field resize-none"
            />
          </div>
        </div>

        {/* Memory & Security */}
        <div className="hud-card glass-panel afterglow-card space-y-4 p-5">
          <h3 className="text-base font-medium text-white">Memory & Device Security</h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Max Answer Length (words)
              </label>
              <input
                type="number"
                min={15}
                max={500}
                value={maxAnswerWords}
                onChange={(e) => setMaxAnswerWords(Number(e.target.value))}
                className="input-field font-mono"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Conversation Memory Window
              </label>
              <input
                type="number"
                min={0}
                max={50}
                value={memoryWindow}
                onChange={(e) => setMemoryWindow(Number(e.target.value))}
                className="input-field font-mono"
              />
            </div>
          </div>

          <div className="glass-subpanel space-y-2 p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                <AnimatedIcon icon={ShieldCheck} mode="pulse" className="h-4 w-4 text-emerald-400" />
                <span>AI Provider Key Status</span>
              </span>
              <span
                className={`font-mono ${
                  settings?.openai_configured ? "text-emerald-300" : "text-amber-300"
                }`}
              >
                {settings?.openai_configured ? "Configured (Server Env)" : "Missing"}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-zinc-400">
              All API credentials stay in backend server environment variables and are never returned to the browser or ESP32.
            </p>
          </div>

          {/* ElevenLabs Multi-Key Credit Failover Pool */}
          <div className="glass-subpanel space-y-2.5 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-zinc-200">
                ElevenLabs Credit Failover Pool
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-sky-300">
                  {settings?.elevenlabs_pool?.available_keys ?? 0}/
                  {settings?.elevenlabs_pool?.total_keys ?? 0} Ready
                </span>
                <button
                  type="button"
                  disabled={resettingKeys}
                  onClick={() => void handleResetElevenLabsPool()}
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.05] px-2.5 py-1 text-[10px] text-zinc-200 transition hover:border-sky-400/40 hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{resettingKeys ? "Resetting..." : "Reset Pool"}</span>
                </button>
              </div>
            </div>

            {settings?.elevenlabs_pool && settings.elevenlabs_pool.keys.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {settings.elevenlabs_pool.keys.map((k) => (
                  <span
                    key={k.index}
                    className={`rounded-lg border px-2 py-1 font-mono text-[10px] ${
                      k.status === "active"
                        ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                        : k.status === "exhausted"
                        ? "border-rose-400/40 bg-rose-500/15 text-rose-300"
                        : "border-white/[0.1] bg-white/[0.04] text-zinc-300"
                    }`}
                  >
                    #{k.index} {k.masked} · {k.status}
                  </span>
                ))}
              </div>
            ) : (
              <p className="font-mono text-[11px] text-zinc-400">
                No ElevenLabs keys configured (using Edge-TTS fallback).
              </p>
            )}

            <p className="text-[11px] leading-relaxed text-zinc-400">
              Automatically rotates to the next key in <code className="text-zinc-200">ELEVENLABS_API_KEYS</code> when credits run out, and falls back to Edge-TTS if all keys are depleted.
            </p>
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="font-medium text-zinc-400">
                Rotate Device Auth Token (min 12 chars)
              </label>
              <span className="font-mono text-zinc-400">
                Current: {settings?.device_token_masked || "Not set"}
              </span>
            </div>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-zinc-500" />
              <input
                type="password"
                value={newDeviceToken}
                onChange={(e) => setNewDeviceToken(e.target.value)}
                placeholder="Enter new ESP32 device token to rotate..."
                minLength={12}
                className="input-field pl-10 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Optional Dashboard Access Token (session only)
            </label>
            <input
              type="password"
              value={dashboardToken}
              onChange={(e) => setDashboardToken(e.target.value)}
              placeholder="Only needed if DASHBOARD_ACCESS_TOKEN is set"
              className="input-field font-mono"
            />
          </div>
        </div>
      </div>
    </form>
  );
}
