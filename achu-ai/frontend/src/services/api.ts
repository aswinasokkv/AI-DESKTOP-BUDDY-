import type {
  AnalyticsResponse,
  BootstrapResponse,
  ChatResponse,
  ConversationDetail,
  ConversationSummary,
  HealthResponse,
  RobotCommandPayload,
  RobotCommandResponse,
  RobotStatusResponse,
  RuntimeSettingsResponse,
  VoiceLabAskResponse,
  VoiceLabTranscribeResponse,
} from "../types";

const DEFAULT_CLOUD_BACKEND = "https://ultron-ai-backend-78g2.onrender.com";

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (typeof window !== "undefined" && window.location.hostname.endsWith(".vercel.app")) {
    return DEFAULT_CLOUD_BACKEND;
  }
  return "";
}

function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  return base ? `${base}${path}` : path;
}

function getAuthHeaders(): Record<string, string> {
  const token = window.sessionStorage.getItem("achu_dashboard_token") || "";
  return token ? { "X-Dashboard-Token": token } : {};
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
  } catch {
    // ignore non-JSON body
  }
  return `Request failed with HTTP ${res.status} (${res.statusText || "Error"}).`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: {
      ...getAuthHeaders(),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  return (await res.json()) as T;
}

export const api = {
  getBootstrap: async (): Promise<BootstrapResponse> => {
    try {
      return await requestJson<BootstrapResponse>("/api/dashboard/bootstrap");
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes("404") || err.message.toLowerCase().includes("not found"))
      ) {
        const [health, robot_status, analytics, settings] = await Promise.all([
          requestJson<HealthResponse>("/api/health"),
          requestJson<RobotStatusResponse>("/api/robot/status"),
          requestJson<AnalyticsResponse>("/api/analytics"),
          requestJson<RuntimeSettingsResponse>("/api/settings"),
        ]);
        return { health, robot_status, analytics, settings };
      }
      throw err;
    }
  },

  getHealth: () => requestJson<HealthResponse>("/api/health"),

  getRobotStatus: () => requestJson<RobotStatusResponse>("/api/robot/status"),

  sendRobotCommand: (payload: RobotCommandPayload) =>
    requestJson<RobotCommandResponse>("/api/robot/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  resetElevenLabsPool: () =>
    requestJson<RuntimeSettingsResponse>("/api/settings/elevenlabs/reset", {
      method: "POST",
    }),

  getAnalytics: () => requestJson<AnalyticsResponse>("/api/analytics"),

  sendChat: (payload: { session_id: string; message: string; device_id?: string }) =>
    requestJson<ChatResponse>("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  sendChatStream: async (
    payload: { session_id: string; message: string; device_id?: string },
    callbacks: {
      onDelta?: (chunk: string) => void;
      onSearch?: (query: string) => void;
    } = {}
  ): Promise<ChatResponse> => {
    const res = await fetch(apiUrl("/api/chat/stream"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    });

    if (res.status === 404 || !res.body) {
      const fallback = await api.sendChat(payload);
      callbacks.onDelta?.(fallback.response);
      return fallback;
    }

    if (!res.ok) {
      throw new Error(await parseError(res));
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalResponse: ChatResponse | null = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";

      for (const frame of frames) {
        const dataLines = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim());
        if (dataLines.length === 0) continue;

        let evt: Record<string, unknown>;
        try {
          evt = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (evt.type === "delta" && typeof evt.text === "string") {
          callbacks.onDelta?.(evt.text);
        } else if (evt.type === "search" && typeof evt.query === "string") {
          callbacks.onSearch?.(evt.query);
        } else if (evt.type === "error") {
          throw new Error(
            typeof evt.detail === "string" ? evt.detail : "Streaming chat failed."
          );
        } else if (evt.type === "done") {
          finalResponse = evt as unknown as ChatResponse;
        }
      }
    }

    if (!finalResponse) {
      throw new Error("Stream ended before receiving final response.");
    }
    return finalResponse;
  },

  synthesizeSpeechPcm: async (payload: {
    text: string;
    voice?: string;
    model?: string;
    emotion?: string;
  }): Promise<{ pcmBuffer: ArrayBuffer; processingMs: number }> => {
    const res = await fetch(apiUrl("/api/robot/text-to-speech"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    const processingMs = Number(res.headers.get("X-Processing-Ms") || "0");
    const pcmBuffer = await res.arrayBuffer();
    return { pcmBuffer, processingMs };
  },

  transcribeWav: async (wavBlob: Blob, language?: string): Promise<VoiceLabTranscribeResponse> => {
    const form = new FormData();
    form.append("audio", wavBlob, "recording.wav");
    if (language) {
      form.append("language", language);
    }
    return requestJson<VoiceLabTranscribeResponse>("/api/voice-lab/transcribe", {
      method: "POST",
      body: form,
    });
  },

  askVoiceLab: async (params: {
    wavBlob: Blob;
    sessionId: string;
    voice?: string;
    language?: string;
  }): Promise<VoiceLabAskResponse> => {
    const form = new FormData();
    form.append("audio", params.wavBlob, "recording.wav");
    form.append("session_id", params.sessionId);
    if (params.voice) {
      form.append("voice", params.voice);
    }
    if (params.language) {
      form.append("language", params.language);
    }
    return requestJson<VoiceLabAskResponse>("/api/voice-lab/ask", {
      method: "POST",
      body: form,
    });
  },

  listConversations: (search = "") => {
    const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    return requestJson<{ conversations: ConversationSummary[]; count: number }>(
      `/api/conversations${qs}`
    );
  },

  getConversation: (sessionId: string) =>
    requestJson<ConversationDetail>(
      `/api/conversations/${encodeURIComponent(sessionId)}`
    ),

  deleteConversation: (sessionId: string) =>
    requestJson<{ deleted: boolean; session_id: string }>(
      `/api/conversations/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" }
    ),

  getSettings: () => requestJson<RuntimeSettingsResponse>("/api/settings"),

  updateSettings: (payload: {
    stt_model?: string;
    chat_model?: string;
    tts_model?: string;
    tts_voice?: string;
    tts_instructions?: string;
    max_answer_words?: number;
    memory_window?: number;
    new_device_auth_token?: string;
  }) =>
    requestJson<RuntimeSettingsResponse>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
};
