import { useCallback, useEffect, useState } from "react";
import { Bot, Clock, MessageSquare, Search, Trash2, User } from "lucide-react";
import { api } from "../services/api";
import type { ConversationDetail, ConversationSummary } from "../types";

interface HistoryPageProps {
  onOpenInChat: (sessionId: string) => void;
  onActivityChanged: () => void;
}

export function HistoryPage({ onOpenInChat, onActivityChanged }: HistoryPageProps) {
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-white">Conversation History</h2>
          <p className="text-sm text-zinc-400">
            Search, inspect, resume, or delete persistent robot and web sessions.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search questions or answers..."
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Session List */}
        <div className="glass-panel space-y-2 p-4 lg:col-span-2">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-20 animate-pulse rounded-xl bg-[#1F1F1F]" />
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <MessageSquare className="mb-2 h-8 w-8 text-zinc-500" />
              <p className="text-sm font-medium text-zinc-300">No conversations found</p>
              <p className="mt-1 text-xs text-zinc-500">
                Start chatting or speak to ULTRON AI to store persistent sessions.
              </p>
            </div>
          ) : (
            sessions.map((s) => {
              const active = selectedId === s.session_id;
              return (
                <div
                  key={s.session_id}
                  className={`rounded-xl border p-3 transition-all duration-200 ${
                    active
                      ? "border-blue-500/50 bg-blue-600/15"
                      : "border-white/10 bg-[#1F1F1F]/70 hover:border-white/20"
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
                    <span>{s.device_id} · {s.message_count} msgs</span>
                    <span>
                      {s.updated_at ? new Date(s.updated_at).toLocaleDateString() : ""}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Message Detail Viewer */}
        <div className="glass-panel flex min-h-[420px] flex-col p-5 lg:col-span-3">
          {loadingDetail ? (
            <div className="space-y-3">
              <div className="h-12 w-1/2 animate-pulse rounded-xl bg-[#1F1F1F]" />
              <div className="h-24 animate-pulse rounded-xl bg-[#1F1F1F]" />
            </div>
          ) : !detail ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <Clock className="mb-2 h-8 w-8 text-zinc-500" />
              <p className="text-sm font-medium text-zinc-300">Select a conversation session</p>
              <p className="mt-1 text-xs text-zinc-500">
                Inspect full question and answer history, timestamps, and per stage latency.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-base font-medium text-white">{detail.title}</h3>
                  <p className="font-mono text-xs text-zinc-400">
                    {detail.session_id} · Device: {detail.device_id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenInChat(detail.session_id)}
                  className="btn-primary text-xs"
                >
                  Continue in Live Chat
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {detail.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl border p-3 ${
                      m.role === "user"
                        ? "border-blue-500/25 bg-blue-500/10"
                        : "border-white/10 bg-[#1F1F1F]"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                        {m.role === "user" ? (
                          <User className="h-3.5 w-3.5 text-blue-400" />
                        ) : (
                          <Bot className="h-3.5 w-3.5 text-violet-400" />
                        )}
                        <span>{m.role === "user" ? "User" : "ULTRON AI"}</span>
                      </span>
                      <span className="font-mono text-[11px]">
                        {m.created_at ? new Date(m.created_at).toLocaleTimeString() : ""}
                        {m.processing_ms ? ` · ${m.processing_ms} ms` : ""}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-zinc-100">{m.content}</p>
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
