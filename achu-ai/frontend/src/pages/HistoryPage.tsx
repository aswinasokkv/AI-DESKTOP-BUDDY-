import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Clock, Database, MessageSquare, Search, Trash2, User } from "lucide-react";
import { AnimatedText } from "../components/AnimatedText";
import { HudIconBadge } from "../components/HudIconBadge";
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
    <div ref={pageRef} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <HudIconBadge icon={Database} tone="blue" />
          <div>
            <p className="hud-kicker">Persistent SQLite Archive</p>
            <AnimatedText
              text="MEMORY LOGS"
              as="h2"
              mode="chars"
              className="mt-0.5 text-xl font-bold tracking-wider text-white sm:text-2xl"
            />
            <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
              Search, inspect, resume, or purge robot voice and dashboard sessions.
            </p>
          </div>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter logs by keyword..."
            className="input-field pl-9"
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        {/* Session Threads */}
        <div className="hud-card glass-panel max-h-72 space-y-2.5 overflow-y-auto p-4 lg:col-span-2 lg:max-h-[600px]">
          <div className="mb-1 flex items-center justify-between">
            <span className="hud-kicker">Saved Threads</span>
            <span className="font-mono text-[11px] text-zinc-400">{sessions.length}</span>
          </div>

          {loading ? (
            <div className="space-y-2.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-xl bg-[#14192A]" />
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-zinc-400">
              <MessageSquare className="mx-auto mb-2 h-6 w-6 text-zinc-500" />
              No persistent memory threads yet.
            </div>
          ) : (
            sessions.map((s) => {
              const active = selectedId === s.session_id;
              return (
                <div
                  key={s.session_id}
                  className={`rounded-xl border p-3 transition-all duration-200 ${
                    active
                      ? "border-violet-400/45 bg-gradient-to-r from-blue-600/20 to-violet-600/20 shadow-[0_0_20px_-6px_rgba(139,92,246,0.5)]"
                      : "border-white/[0.08] bg-[#121625]/85 hover:border-white/20"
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
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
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
        <div className="hud-card glass-panel flex min-h-[360px] flex-col p-4 sm:p-5 lg:col-span-3 lg:min-h-[460px]">
          {loadingDetail ? (
            <div className="space-y-3">
              <div className="h-12 w-1/2 animate-pulse rounded-xl bg-[#14192A]" />
              <div className="h-24 animate-pulse rounded-xl bg-[#14192A]" />
            </div>
          ) : !detail ? (
            <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
              <Clock className="mb-2 h-8 w-8 text-violet-300/70" />
              <p className="text-sm font-medium text-zinc-200">Select a memory thread</p>
              <p className="mt-1 max-w-sm text-xs text-zinc-500">
                Inspect saved questions, AI replies, timestamps, and processing latency, or resume in Neural Chat.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-medium text-white">{detail.title}</h3>
                  <p className="truncate font-mono text-xs text-zinc-400">
                    {detail.session_id} · {detail.device_id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenInChat(detail.session_id)}
                  className="btn-primary text-xs"
                >
                  Resume in Neural Chat
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {detail.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl border p-3.5 ${
                      m.role === "user"
                        ? "border-blue-400/30 bg-blue-600/15"
                        : "border-white/[0.08] bg-[#121625]/90"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                        {m.role === "user" ? (
                          <User className="h-3.5 w-3.5 text-blue-400" />
                        ) : (
                          <Bot className="h-3.5 w-3.5 text-violet-400" />
                        )}
                        <span>{m.role === "user" ? "Operator" : "ULTRON"}</span>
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
