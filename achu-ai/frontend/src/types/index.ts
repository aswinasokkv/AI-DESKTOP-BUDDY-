export type RobotState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "offline"
  | "error"
  | "sleepy"
  | "happy";

export type RobotMood =
  | "IDLE"
  | "LISTENING"
  | "THINKING"
  | "SPEAKING"
  | "HAPPY"
  | "ERROR"
  | "SLEEPY";

export type DashboardSection =
  | "overview"
  | "chat"
  | "voicelab"
  | "monitor"
  | "history"
  | "settings";

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  environment: string;
  uptime_seconds: number;
  timestamp: string;
  ai_configured: boolean;
  ai_provider?: string;
  google_search_enabled?: boolean;
  device_auth_configured: boolean;
  ffmpeg_available: boolean;
  database_ok: boolean;
  models: {
    stt: string;
    chat: string;
    tts: string;
    voice: string;
  };
}

export interface RobotStatusResponse {
  server_status: string;
  ai_configured: boolean;
  uptime_seconds: number;
  robot: {
    online: boolean;
    device_id: string;
    state: RobotState;
    mood: RobotMood;
    last_heartbeat: string | null;
    last_interaction: string | null;
    wifi_rssi: number | null;
    ip_address: string | null;
    sample_rate: number;
    mic_status: string;
    speaker_status: string;
    firmware_version: string | null;
  };
  metrics: {
    total_questions: number;
    total_conversations: number;
    avg_processing_ms: number | null;
    last_processing_ms: number | null;
  };
}

export interface ChatResponse {
  conversation_id: number;
  session_id: string;
  message: string;
  response: string;
  mood: RobotMood;
  emotion?: string;
  search_queries?: string[];
  model: string;
  processing_ms: number;
  created_at: string;
}

export interface VoiceLabTranscribeResponse {
  transcript: string;
  model: string;
  processing_ms: number;
  audio: {
    sample_rate: number;
    channels: number;
    duration_seconds: number;
  };
}

export interface VoiceLabAskResponse {
  session_id: string;
  transcript: string;
  answer: string;
  mood: RobotMood;
  emotion?: string;
  search_queries?: string[];
  processing_ms: number;
  stt_ms: number;
  llm_ms: number;
  tts_ms: number;
  audio_format: {
    encoding: string;
    sample_rate: number;
    channels: number;
    bit_depth: number;
  };
  pcm_base64: string;
}

export interface ConversationSummary {
  id: number;
  session_id: string;
  device_id: string;
  title: string;
  message_count: number;
  last_message: string;
  last_role: "user" | "assistant" | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ConversationMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  source: string;
  language: string | null;
  mood: RobotMood | null;
  processing_ms: number | null;
  stt_ms: number | null;
  llm_ms: number | null;
  tts_ms: number | null;
  created_at: string | null;
}

export interface ConversationDetail {
  id: number;
  session_id: string;
  device_id: string;
  title: string;
  created_at: string | null;
  updated_at: string | null;
  messages: ConversationMessage[];
}

export interface AnalyticsResponse {
  latency_history: Array<{
    id: number;
    label: string;
    total_ms: number;
    stt_ms: number;
    llm_ms: number;
    tts_ms: number;
    source: string;
  }>;
  activity_series: Array<{
    date: string;
    voice: number;
    text: number;
  }>;
}

export interface RuntimeSettingsResponse {
  stt_model: string;
  chat_model: string;
  tts_model: string;
  tts_voice: string;
  tts_instructions: string;
  max_answer_words: number;
  memory_window: number;
  openai_configured: boolean;
  device_auth_configured: boolean;
  device_token_masked: string;
  options: {
    stt_models: string[];
    chat_models: string[];
    tts_models: string[];
    tts_voices: string[];
  };
}

export interface BootstrapResponse {
  health: HealthResponse;
  robot_status: RobotStatusResponse;
  analytics: AnalyticsResponse;
  settings: RuntimeSettingsResponse;
}
