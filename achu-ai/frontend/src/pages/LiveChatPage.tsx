import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Mic,
  Plus,
  Send,
  Square,
  Trash2,
  User,
  Volume2,
} from "lucide-react";
import { AnimatedIcon } from "../components/AnimatedIcon";
import { AnimatedText } from "../components/AnimatedText";
import { useSectionMotion } from "../hooks/useSectionMotion";
import { useWavRecorder } from "../hooks/useWavRecorder";
import { api } from "../services/api";
import { base64PcmToWavUrl, rawPcmBytesToWavUrl } from "../services/audioUtils";

interface LocalChatItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  source: "text" | "voice";
  emotion?: string;
  searchQueries?: string[];
  audioUrl?: string;
  processingMs?: number;
  createdAt: string;
}

interface LiveChatPageProps {
  activeSessionId: string;
  onSessionChange: (sessionId: string) => void;
  onActivityCompleted: () => void;
}

function createSessionId(): string {
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function LiveChatPage({
  activeSessionId,
  onSessionChange,
  onActivityCompleted,
}: LiveChatPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  useSectionMotion(pageRef, []);

  const [messages, setMessages] = useState<LocalChatItem[]>([]);
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);

  const recorder = useWavRecorder();
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const queued = window.sessionStorage.getItem("ultron_quick_prompt");
    if (queued) {
      window.sessionStorage.removeItem("ultron_quick_prompt");
      setInputText(queued);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadExistingSession() {
      if (activeSessionId.startsWith("web-") && messages.length === 0) {
        return;
      }
      setLoadingSession(true);
      setError(null);
      try {
        const detail = await api.getConversation(activeSessionId);
        if (!cancelled) {
          setMessages(
            detail.messages.map((m) => ({
              id: String(m.id),
              role: m.role,
              content: m.content,
              source: m.source === "voice" || m.source === "voice_lab" ? "voice" : "text",
              processingMs: m.processing_ms ?? undefined,
              createdAt: m.created_at || new Date().toISOString(),
            })),
          );
        }
      } catch {
        if (!cancelled) {
          setMessages([]);
        }
      } finally {
        if (!cancelled) {
          setLoadingSession(false);
        }
      }
    }
    void loadExistingSession();
    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  const playUrl = (url: string) => {
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    const audio = new Audio(url);
    audioElRef.current = audio;
    void audio.play().catch((err) => {
      setError(`Audio playback blocked or failed: ${err instanceof Error ? err.message : "Unknown"}`);
    });
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || sending) return;

    setError(null);
    setInputText("");
    setSending(true);
    setStatusLabel("Thinking...");

    const optimisticId = `tmp-${Date.now()}`;
    const streamingId = `ai-${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        role: "user",
        content: text,
        source: "text",
        createdAt: new Date().toISOString(),
      },
      {
        id: streamingId,
        role: "assistant",
        content: "",
        source: "text",
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const res = await api.sendChatStream(
        {
          session_id: activeSessionId,
          message: text,
          device_id: "web-dashboard",
        },
        {
          onDelta: (chunk) => {
            setStatusLabel(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === streamingId ? { ...m, content: `${m.content}${chunk}` } : m,
              ),
            );
          },
          onSearch: (query) => {
            setStatusLabel(`Searching web: ${query}...`);
          },
        },
      );
      setMessages((prev) =>
        prev.map((m) =>
          m.id === streamingId
            ? {
                ...m,
                content: res.response,
                emotion: res.emotion,
                searchQueries: res.search_queries,
                processingMs: res.processing_ms,
                createdAt: res.created_at,
              }
            : m,
        ),
      );
      onActivityCompleted();
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== streamingId));
      setError(err instanceof Error ? err.message : "Failed to send chat message.");
    } finally {
      setSending(false);
      setStatusLabel(null);
    }
  };

  const handleVoiceToggle = async () => {
    setError(null);
    if (!recorder.isRecording) {
      await recorder.startRecording();
      return;
    }

    const wavBlob = await recorder.stopRecording();
    if (!wavBlob) return;

    setSending(true);
    setStatusLabel("Processing voice...");
    try {
      const res = await api.askVoiceLab({
        wavBlob,
        sessionId: activeSessionId,
      });
      const audioUrl = base64PcmToWavUrl(res.pcm_base64, 16000, 1);

      setMessages((prev) => [
        ...prev,
        {
          id: `u-voice-${Date.now()}`,
          role: "user",
          content: res.transcript,
          source: "voice",
          createdAt: new Date().toISOString(),
        },
        {
          id: `a-voice-${Date.now() + 1}`,
          role: "assistant",
          content: res.answer,
          source: "voice",
          emotion: res.emotion,
          searchQueries: res.search_queries,
          audioUrl,
          processingMs: res.processing_ms,
          createdAt: new Date().toISOString(),
        },
      ]);
      playUrl(audioUrl);
      onActivityCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voice query failed.");
    } finally {
      setSending(false);
      setStatusLabel(null);
    }
  };

  const handleSpeakMessage = async (item: LocalChatItem) => {
    if (item.audioUrl) {
      playUrl(item.audioUrl);
      return;
    }
    setSpeakingId(item.id);
    setError(null);
    try {
      const { pcmBuffer } = await api.synthesizeSpeechPcm({
        text: item.content,
        emotion: item.emotion,
      });
      const url = rawPcmBytesToWavUrl(pcmBuffer, 16000, 1);
      setMessages((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, audioUrl: url } : m)),
      );
      playUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to synthesize speech.");
    } finally {
      setSpeakingId(null);
    }
  };

  const handleClearConversation = async () => {
    setError(null);
    try {
      await api.deleteConversation(activeSessionId);
    } catch {
      // ignore if unsaved
    }
    setMessages([]);
    onSessionChange(createSessionId());
    onActivityCompleted();
  };

  const handleNewConversation = () => {
    setError(null);
    setMessages([]);
    onSessionChange(createSessionId());
  };

  return (
    <div ref={pageRef}>
      <div className="hud-card glass-panel flex h-[calc(100dvh-16rem)] min-h-[440px] flex-col overflow-hidden sm:h-[calc(100vh-14.5rem)]">
        {/* Minimal Clean Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <div>
            <AnimatedText
              text="AI Chat"
              as="h2"
              mode="words"
              className="font-display text-lg font-semibold text-white"
            />
            <p className="font-mono text-[11px] text-zinc-400">
              {activeSessionId} · English & Malayalam
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={handleNewConversation} className="btn-secondary py-1.5 text-xs">
              <Plus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={handleClearConversation}
              disabled={messages.length === 0}
              className="btn-secondary py-1.5 text-xs text-rose-300 hover:border-rose-400/35"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* Message Stream */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {loadingSession ? (
            <div className="space-y-3">
              <div className="h-14 w-2/3 animate-pulse rounded-2xl bg-white/[0.04]" />
              <div className="ml-auto h-14 w-2/3 animate-pulse rounded-2xl bg-white/[0.04]" />
            </div>
          ) : messages.length === 0 ? (
            <div className="afterglow-card flex h-full flex-col items-center justify-center rounded-2xl p-6 text-center">
              <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-purple-300/25 bg-purple-400/15 text-[#DFC5FE]">
                <AnimatedIcon icon={Bot} mode="float" className="h-5 w-5" />
              </span>
              <h3 className="font-display text-base font-semibold text-white">
                Start talking with Ultron
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400 sm:text-sm">
                Ask anything in English or Malayalam using text or the microphone button below. Context persists per session.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 sm:gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.role === "assistant" && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-purple-300/25 bg-purple-400/15">
                    <Bot className="h-4 w-4 text-[#DFC5FE]" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl border px-4 py-3 text-sm sm:max-w-[78%] ${
                    msg.role === "user"
                      ? "border-purple-300/25 bg-[#DFC5FE]/15 text-white"
                      : "border-white/[0.07] bg-white/[0.03] text-zinc-100"
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">
                    {msg.content || (
                      <span className="inline-flex items-center gap-2 text-zinc-400">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#DFC5FE]" />
                        <span>{statusLabel || "Thinking..."}</span>
                      </span>
                    )}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span className="font-mono">
                      {msg.source}
                      {msg.emotion ? ` · ${msg.emotion}` : ""}
                      {msg.searchQueries && msg.searchQueries.length > 0
                        ? ` · Web: ${msg.searchQueries[0]}`
                        : ""}
                      {msg.processingMs ? ` · ${msg.processingMs} ms` : ""}
                    </span>
                    {msg.role === "assistant" && msg.content && (
                      <button
                        type="button"
                        onClick={() => void handleSpeakMessage(msg)}
                        disabled={speakingId === msg.id}
                        className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-[#DFC5FE] transition hover:border-purple-300/35 hover:text-white disabled:opacity-50"
                      >
                        <Volume2 className="h-3 w-3" />
                        <span>
                          {speakingId === msg.id ? "Loading..." : msg.audioUrl ? "Replay" : "Speak"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {msg.role === "user" && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.05]">
                    <User className="h-4 w-4 text-zinc-300" />
                  </div>
                )}
              </div>
            ))
          )}
          {sending && statusLabel && messages[messages.length - 1]?.role !== "assistant" && (
            <div className="flex justify-start gap-2.5 sm:gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-purple-300/25 bg-purple-400/15">
                <Bot className="h-4 w-4 text-[#DFC5FE]" />
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3 text-sm text-zinc-400">
                <span className="inline-flex items-center gap-2">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#DFC5FE]" />
                  <span>{statusLabel}</span>
                </span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {(error || recorder.error) && (
          <div
            role="alert"
            className="mx-4 mb-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 sm:mx-5"
          >
            {error || recorder.error}
          </div>
        )}

        {/* Rounded Composer */}
        <form
          onSubmit={handleSendText}
          className="border-t border-white/[0.06] bg-[#0B0A10]/85 p-3 sm:p-4"
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleVoiceToggle()}
              disabled={sending}
              aria-label={recorder.isRecording ? "Stop voice recording" : "Record voice message"}
              className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-medium transition ${
                recorder.isRecording
                  ? "border-rose-400/50 bg-rose-500/20 text-rose-200"
                  : "border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:border-purple-300/35"
              }`}
            >
              {recorder.isRecording ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span className="font-mono">{recorder.durationSec.toFixed(1)}s</span>
                </>
              ) : (
                <AnimatedIcon icon={Mic} mode="pulse" className="h-4 w-4 text-[#DFC5FE]" />
              )}
            </button>

            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                recorder.isRecording
                  ? "Listening through microphone..."
                  : "Ask Ultron anything..."
              }
              disabled={sending || recorder.isRecording}
              className="input-field h-10 rounded-full"
            />

            <button
              type="submit"
              disabled={sending || recorder.isRecording || !inputText.trim()}
              className="btn-primary h-10 shrink-0 px-4"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{sending ? "..." : "Send"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
