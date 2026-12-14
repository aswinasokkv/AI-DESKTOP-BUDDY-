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
      // Skip backend lookup for freshly generated local sessions before first turn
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
            }))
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
        prev.map((m) => (m.id === item.id ? { ...m, audioUrl: url } : m))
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
    <div className="glass-panel flex h-[calc(100vh-9.5rem)] min-h-[540px] flex-col overflow-hidden">
      {/* Chat Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Live AI Chat</h2>
          <p className="font-mono text-xs text-zinc-400">
            Session: {activeSessionId} · Bilingual English & Malayalam
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleNewConversation} className="btn-secondary">
            <Plus className="h-4 w-4" />
            <span>New Chat</span>
          </button>
          <button
            type="button"
            onClick={handleClearConversation}
            disabled={messages.length === 0}
            className="btn-secondary text-rose-300 hover:border-rose-500/40"
          >
            <Trash2 className="h-4 w-4" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {loadingSession ? (
          <div className="space-y-3">
            <div className="h-16 w-2/3 animate-pulse rounded-xl bg-[#1F1F1F]" />
            <div className="ml-auto h-16 w-2/3 animate-pulse rounded-xl bg-[#1F1F1F]" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-blue-500/30 bg-blue-500/10">
              <Bot className="h-6 w-6 text-blue-400" />
            </div>
            <h3 className="text-base font-medium text-white">Start talking with ULTRON AI</h3>
            <p className="mt-1 max-w-md text-sm text-zinc-400">
              Type a message below or tap the microphone button to speak in English or Malayalam. Conversation context is preserved under this session ID.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {msg.role === "assistant" && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-500/40 bg-violet-500/15">
                  <Bot className="h-4 w-4 text-violet-300" />
                </div>
              )}

              <div
                className={`max-w-[82%] rounded-2xl border px-4 py-3 text-sm ${
                  msg.role === "user"
                    ? "border-blue-500/35 bg-blue-600/20 text-white"
                    : "border-white/10 bg-[#1F1F1F] text-zinc-100"
                }`}
              >
                <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-[11px] text-zinc-400">
                  <span className="font-mono">
                    {msg.source === "voice" ? "Voice" : "Text"}
                    {msg.emotion ? ` · ${msg.emotion}` : ""}
                    {msg.searchQueries && msg.searchQueries.length > 0
                      ? ` · Google: ${msg.searchQueries[0]}`
                      : ""}
                    {msg.processingMs ? ` · ${msg.processingMs} ms` : ""}
                  </span>
                  {msg.role === "assistant" && (
                    <button
                      type="button"
                      onClick={() => void handleSpeakMessage(msg)}
                      disabled={speakingId === msg.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#272727] px-2 py-1 text-xs font-medium text-blue-300 transition hover:border-blue-400/50 hover:text-white disabled:opacity-50"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>
                        {speakingId === msg.id
                          ? "Generating..."
                          : msg.audioUrl
                          ? "Play PCM"
                          : "Speak"}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {msg.role === "user" && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-blue-500/40 bg-blue-500/15">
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
          className="mx-5 mb-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          {error || recorder.error}
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={handleSendText}
        className="border-t border-white/10 bg-[#121214] p-4"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleVoiceToggle()}
            disabled={sending}
            aria-label={recorder.isRecording ? "Stop voice recording" : "Record voice message"}
            className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-medium transition-all duration-300 ease-achu focus:outline-none focus:ring-2 focus:ring-blue-500/60 ${
              recorder.isRecording
                ? "border-rose-500/60 bg-rose-600/20 text-rose-200"
                : "border-white/15 bg-[#272727] text-zinc-200 hover:border-blue-400/50"
            }`}
          >
            {recorder.isRecording ? (
              <>
                <Square className="h-4 w-4 fill-current" />
                <span className="font-mono text-xs">{recorder.durationSec.toFixed(1)}s</span>
              </>
            ) : (
              <Mic className="h-4 w-4 text-blue-400" />
            )}
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              recorder.isRecording
                ? "Listening through browser microphone..."
                : "Ask ULTRON AI anything in English or Malayalam..."
            }
            disabled={sending || recorder.isRecording}
            className="input-field h-10"
          />

          <button
            type="submit"
            disabled={sending || recorder.isRecording || !inputText.trim()}
            className="btn-primary h-10 shrink-0 px-4"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">{sending ? "Thinking..." : "Send"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
