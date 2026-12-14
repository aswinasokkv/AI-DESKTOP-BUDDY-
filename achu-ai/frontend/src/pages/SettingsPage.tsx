import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Cpu, KeyRound, Save, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { AnimatedText } from "../components/AnimatedText";
import { HudIconBadge } from "../components/HudIconBadge";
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
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      setSavedBanner("Configuration synced to cloud backend.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form ref={pageRef} onSubmit={handleSave} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <HudIconBadge icon={SlidersHorizontal} tone="violet" />
          <div>
            <p className="hud-kicker">Runtime Pipeline & Vault</p>
            <AnimatedText
              text="SYSTEM CONFIG"
              as="h2"
              mode="chars"
              className="mt-0.5 text-xl font-bold tracking-wider text-white sm:text-2xl"
            />
            <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
              Tune AI models, voice persona, context memory window, and ESP32 authentication.
            </p>
          </div>
        </div>
        <button type="submit" disabled={saving} className="btn-primary w-full sm:w-auto">
          <Save className="h-4 w-4" />
          <span>{saving ? "Syncing..." : "Commit Config"}</span>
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

      {savedBanner && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* AI Model Stack */}
        <div className="hud-card glass-panel space-y-4 p-5">
          <div className="flex items-center gap-2.5">
            <HudIconBadge icon={Cpu} tone="blue" size="sm" />
            <h3 className="text-sm font-semibold text-white">01 · Neural & Voice Models</h3>
          </div>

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
                  <option key={m} value={m}>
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
                <option key={m} value={m}>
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
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Default Voice ID
              </label>
              <select
                value={ttsVoice}
                onChange={(e) => setTtsVoice(e.target.value)}
                className="input-field"
              >
                {(settings?.options.tts_voices || ["alloy", "nova", "coral", "verse"]).map((v) => (
                  <option key={v} value={v}>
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
        <div className="hud-card glass-panel space-y-4 p-5">
          <div className="flex items-center gap-2.5">
            <HudIconBadge icon={ShieldCheck} tone="emerald" size="sm" />
            <h3 className="text-sm font-semibold text-white">02 · Memory & Vault Security</h3>
          </div>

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
                Memory Window (turns)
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
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>Provider Credentials</span>
              </span>
              <span
                className={`font-mono ${
                  settings?.openai_configured ? "text-emerald-300" : "text-amber-300"
                }`}
              >
                {settings?.openai_configured ? "Secured (Server Env)" : "Missing"}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-zinc-400">
              All API credentials (Gemini, OpenAI, ElevenLabs, Google Search) remain isolated inside backend environment variables and are never transmitted to the browser or ESP32.
            </p>
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="font-medium text-zinc-400">
                Rotate Device Auth Token (min 12 chars)
              </label>
              <span className="font-mono text-zinc-400">
                Active: {settings?.device_token_masked || "Not set"}
              </span>
            </div>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-500" />
              <input
                type="password"
                value={newDeviceToken}
                onChange={(e) => setNewDeviceToken(e.target.value)}
                placeholder="Enter new ESP32 device token to rotate..."
                minLength={12}
                className="input-field pl-9 font-mono"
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
              placeholder="Required only if DASHBOARD_ACCESS_TOKEN is enabled"
              className="input-field font-mono"
            />
          </div>
        </div>
      </div>
    </form>
  );
}
