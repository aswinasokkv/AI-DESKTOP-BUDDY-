import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Mic,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
  Volume2,
} from "lucide-react";
import { AnimatedText } from "../components/AnimatedText";
import { HudIconBadge } from "../components/HudIconBadge";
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

    const optimisticId = `tmp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        role: "user",
        content: text,
        source: "text",
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const res = await api.sendChat({
        session_id: activeSessionId,
        message: text,
        device_id: "web-dashboard",
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: "assistant",
          content: res.response,
          source: "text",
          emotion: res.emotion,
          searchQueries: res.search_queries,
          processingMs: res.processing_ms,
          createdAt: res.created_at,
        },
      ]);
      onActivityCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send chat message.");
    } finally {
      setSending(false);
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
      // ignore if session had no saved messages yet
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
      <div className="hud-card glass-panel flex h-[calc(100dvh-10.5rem)] min-h-[480px] flex-col overflow-hidden lg:h-[calc(100vh-8.5rem)]">
        {/* HUD Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0B0E18]/60 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <HudIconBadge icon={Sparkles} tone="violet" />
            <div className="min-w-0">
              <AnimatedText
                text="NEURAL CHAT"
                as="h2"
                mode="chars"
                className="text-base font-bold tracking-wider text-white sm:text-lg"
              />
              <p className="truncate font-mono text-[11px] text-zinc-400">
                ID: {activeSessionId} · EN / ML Link
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewConversation}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={handleClearConversation}
              disabled={messages.length === 0}
              className="btn-secondary px-3 py-1.5 text-xs text-rose-300 hover:border-rose-500/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Purge</span>
            </button>
          </div>
        </div>

        {/* Messages Stream */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {loadingSession ? (
            <div className="space-y-3">
              <div className="h-16 w-2/3 animate-pulse rounded-2xl bg-[#14192A]" />
              <div className="ml-auto h-16 w-2/3 animate-pulse rounded-2xl bg-[#14192A]" />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-400/35 bg-gradient-to-br from-blue-600/20 to-violet-600/25 shadow-[0_0_28px_-6px_rgba(139,92,246,0.65)]">
                <Bot className="h-7 w-7 text-violet-200" />
              </div>
              <p className="hud-kicker">Direct Uplink Ready</p>
              <h3 className="mt-1 text-base font-semibold text-white">
                Communicate with ULTRON
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400 sm:text-sm">
                Enter a text command or engage voice capture in English or Malayalam. Real-time search and contextual memory remain locked to this session.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 sm:gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.role === "assistant" && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/15">
                    <Bot className="h-4 w-4 text-violet-300" />
                  </div>
                )}

                <div
                  className={`max-w-[86%] rounded-2xl border px-3.5 py-2.5 text-sm sm:max-w-[78%] sm:px-4 sm:py-3 ${
                    msg.role === "user"
                      ? "border-violet-400/35 bg-gradient-to-br from-blue-600/20 to-violet-600/20 text-white"
                      : "border-white/[0.09] bg-[#121625]/90 text-zinc-100"
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span className="font-mono">
                      {msg.source === "voice" ? "VOICE" : "TEXT"}
                      {msg.emotion ? ` · ${msg.emotion}` : ""}
                      {msg.searchQueries && msg.searchQueries.length > 0
                        ? ` · Web: ${msg.searchQueries[0]}`
                        : ""}
                      {msg.processingMs ? ` · ${msg.processingMs} ms` : ""}
                    </span>
                    {msg.role === "assistant" && (
                      <button
                        type="button"
                        onClick={() => void handleSpeakMessage(msg)}
                        disabled={speakingId === msg.id}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#1A2036] px-2 py-1 text-xs font-medium text-violet-200 transition hover:border-violet-400/45 hover:text-white disabled:opacity-50"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>
                          {speakingId === msg.id
                            ? "Synth..."
                            : msg.audioUrl
                            ? "Replay"
                            : "Speak"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {msg.role === "user" && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-blue-400/35 bg-blue-500/15">
                    <User className="h-4 w-4 text-blue-300" />
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {/* Error Banner */}
        {(error || recorder.error) && (
          <div
            role="alert"
            className="mx-4 mb-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 sm:mx-5"
          >
            {error || recorder.error}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSendText}
          className="border-t border-white/[0.08] bg-[#0B0E18]/90 p-3 backdrop-blur-xl sm:p-4"
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleVoiceToggle()}
              disabled={sending}
              aria-label={recorder.isRecording ? "Stop voice recording" : "Record voice message"}
              className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-medium transition-all duration-300 ease-achu focus:outline-none focus:ring-2 focus:ring-violet-500/50 ${
                recorder.isRecording
                  ? "border-rose-500/60 bg-rose-600/20 text-rose-200"
                  : "border-white/10 bg-[#14192A] text-zinc-200 hover:border-violet-400/45"
              }`}
            >
              {recorder.isRecording ? (
                <>
                  <Square className="h-4 w-4 fill-current" />
                  <span className="font-mono text-xs">{recorder.durationSec.toFixed(1)}s</span>
                </>
              ) : (
                <Mic className="h-4 w-4 text-violet-300" />
              )}
            </button>

            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                recorder.isRecording
                  ? "Listening through mic..."
                  : "Transmit prompt in English or Malayalam..."
              }
              disabled={sending || recorder.isRecording}
              className="input-field h-10"
            />

            <button
              type="submit"
              disabled={sending || recorder.isRecording || !inputText.trim()}
              className="btn-primary h-10 shrink-0 px-3.5 sm:px-4"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">{sending ? "Thinking..." : "Transmit"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
