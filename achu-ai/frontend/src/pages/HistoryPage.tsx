import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Clock, MessageSquare, Search, Trash2, User } from "lucide-react";
import { AnimatedIcon } from "../components/AnimatedIcon";
import { AnimatedText } from "../components/AnimatedText";
import { useSectionMotion } from "../hooks/useSectionMotion";
import { api } from "../services/api";
import type { ConversationDetail, ConversationSummary } from "../types";

interface HistoryPageProps {
  onOpenInChat: (sessionId: string) => void;
  onActivityChanged: () => void;
}

export function HistoryPage({ onOpenInChat, onActivityChanged }: HistoryPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  useSectionMotion(pageRef, []);

  const [search, setSearch] = useState("");
  const [sessions, setSessions] = useState<ConversationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchList = useCallback(async (query: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listConversations(query);
      setSessions(res.conversations);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load conversation history.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void fetchList(search);
    }, 200);
    return () => window.clearTimeout(handle);
  }, [search, fetchList]);

  const handleSelect = async (sessionId: string) => {
    setSelectedId(sessionId);
    setLoadingDetail(true);
    setError(null);
    try {
      const d = await api.getConversation(sessionId);
      setDetail(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch conversation details.");
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleDelete = async (sessionId: string) => {
    setError(null);
    try {
      await api.deleteConversation(sessionId);
      setSessions((prev) => prev.filter((s) => s.session_id !== sessionId));
      if (selectedId === sessionId) {
        setSelectedId(null);
        setDetail(null);
      }
      onActivityChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete conversation.");
    }
  };

  return (
    <div ref={pageRef} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <AnimatedText
            text="Conversation Archive"
            as="h2"
            mode="words"
            className="font-display text-xl font-semibold text-white"
          />
          <p className="text-xs text-zinc-400 sm:text-sm">
            Search, inspect, resume, or remove stored robot and dashboard sessions.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search archive..."
            className="input-field rounded-full pl-10 text-xs"
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 sm:text-sm"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        {/* Session Threads */}
        <div className="hud-card glass-panel max-h-72 space-y-2.5 overflow-y-auto p-4 lg:col-span-2 lg:max-h-[580px]">
          <div className="mb-1 flex items-center justify-between text-xs text-zinc-400">
            <span>Sessions</span>
            <span className="font-mono">{sessions.length}</span>
          </div>

          {loading ? (
            <div className="space-y-2.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-2xl bg-white/[0.04]" />
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.08] p-6 text-center text-xs text-zinc-400">
              <MessageSquare className="mx-auto mb-2 h-5 w-5 text-zinc-500" />
              No saved sessions found.
            </div>
          ) : (
            sessions.map((s) => {
              const active = selectedId === s.session_id;
              return (
                <div
                  key={s.session_id}
                  className={`rounded-2xl border p-3.5 transition-all duration-200 ${
                    active
                      ? "nav-pill-active border-purple-300/30"
                      : "border-white/[0.06] bg-white/[0.02] hover:border-white/[0.12]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSelect(s.session_id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-sm font-medium text-white">{s.title}</p>
                      <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
                        {s.last_message || "Empty session"}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${s.session_id}`}
                      onClick={() => void handleDelete(s.session_id)}
                      className="rounded-full p-1.5 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-zinc-500">
                    <span className="truncate">{s.device_id} · {s.message_count} msgs</span>
                    <span className="shrink-0">
                      {s.updated_at ? new Date(s.updated_at).toLocaleDateString() : ""}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Thread Inspector */}
        <div className="hud-card glass-panel afterglow-card flex min-h-[360px] flex-col p-5 lg:col-span-3 lg:min-h-[460px]">
          {loadingDetail ? (
            <div className="space-y-3">
              <div className="h-12 w-1/2 animate-pulse rounded-2xl bg-white/[0.04]" />
              <div className="h-24 animate-pulse rounded-2xl bg-white/[0.04]" />
            </div>
          ) : !detail ? (
            <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
              <AnimatedIcon icon={Clock} mode="float" className="mb-2.5 h-7 w-7 text-[#C4A7E7]/85" />
              <p className="text-sm font-medium text-white">Select a conversation</p>
              <p className="mt-1 max-w-sm text-xs text-zinc-400">
                Inspect saved questions, AI responses, timestamps, and per-turn processing latency.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-medium text-white">{detail.title}</h3>
                  <p className="truncate font-mono text-xs text-zinc-400">
                    {detail.session_id} · {detail.device_id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenInChat(detail.session_id)}
                  className="btn-primary py-1.5 text-xs"
                >
                  Open in Chat
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {detail.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl border p-3.5 ${
                      m.role === "user"
                        ? "border-purple-300/25 bg-[#DFC5FE]/10"
                        : "border-white/[0.07] bg-white/[0.03]"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                        {m.role === "user" ? (
                          <User className="h-3.5 w-3.5 text-zinc-300" />
                        ) : (
                          <Bot className="h-3.5 w-3.5 text-[#DFC5FE]" />
                        )}
                        <span>{m.role === "user" ? "User" : "Ultron AI"}</span>
                      </span>
                      <span className="font-mono text-[11px]">
                        {m.created_at ? new Date(m.created_at).toLocaleTimeString() : ""}
                        {m.processing_ms ? ` · ${m.processing_ms} ms` : ""}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
                      {m.content}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
