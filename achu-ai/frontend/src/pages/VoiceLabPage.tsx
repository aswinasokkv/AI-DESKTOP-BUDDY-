import { useRef, useState } from "react";
import {
  AudioWaveform,
  FileAudio,
  Mic,
  Play,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from "lucide-react";
import { AnimatedText } from "../components/AnimatedText";
import { HudIconBadge } from "../components/HudIconBadge";
import { useSectionMotion } from "../hooks/useSectionMotion";
import { useWavRecorder } from "../hooks/useWavRecorder";
import { api } from "../services/api";
import { base64PcmToWavUrl, rawPcmBytesToWavUrl } from "../services/audioUtils";
import type { RuntimeSettingsResponse } from "../types";

interface VoiceLabPageProps {
  settings: RuntimeSettingsResponse | null;
  onActivityCompleted: () => void;
}

const SAMPLE_PROMPTS = [
  {
    label: "Excited Greeting",
    text: "[excited] Hi, ready to roll! What are we building today?",
    emotion: "excited",
  },
  {
    label: "Playful Laugh",
    text: "[playfully] Guess what? [chuckles] My neural voice modulation is fully dialed in!",
    emotion: "playful",
  },
  {
    label: "Malayalam Warm",
    text: "[warmly] നമസ്കാരം! ഇന്ന് ഞാൻ നിങ്ങൾക്ക് എന്ത് സഹായമാണ് ചെയ്യേണ്ടത്?",
    emotion: "warm",
  },
  {
    label: "Whisper Mode",
    text: "[whispers] Everything on the desk is quiet. Standing by for your touch command.",
    emotion: "whisper",
  },
];

const EMOTION_OPTIONS = [
  { value: "warm", label: "Warm" },
  { value: "happy", label: "Happy" },
  { value: "excited", label: "Excited" },
  { value: "playful", label: "Playful" },
  { value: "curious", label: "Curious" },
  { value: "empathetic", label: "Empathetic" },
  { value: "calm", label: "Calm" },
  { value: "whisper", label: "Whispers" },
  { value: "sleepy", label: "Sleepy" },
  { value: "neutral", label: "Neutral" },
];

const AUDIO_TAG_CHIPS = ["[laughs]", "[chuckles]", "[sighs]", "[whispers]", "[excited]", "[curiously]"];

export function VoiceLabPage({ settings, onActivityCompleted }: VoiceLabPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  useSectionMotion(pageRef, []);

  const recorder = useWavRecorder();
  const [wavBlob, setWavBlob] = useState<Blob | null>(null);
  const [wavLabel, setWavLabel] = useState<string>("");
  const [languageHint, setLanguageHint] = useState<string>("");

  const [transcript, setTranscript] = useState<string>("");
  const [aiReply, setAiReply] = useState<string>("");
  const [timings, setTimings] = useState<{
    stt?: number;
    llm?: number;
    tts?: number;
    total?: number;
  }>({});

  const [ttsText, setTtsText] = useState<string>(SAMPLE_PROMPTS[0].text);
  const [selectedVoice, setSelectedVoice] = useState<string>(
    settings?.tts_voice || "JBFqnCBsd6RMkjVDRZzb",
  );
  const [selectedEmotion, setSelectedEmotion] = useState<string>("excited");
  const [generatedAudioUrl, setGeneratedAudioUrl] = useState<string | null>(null);

  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const voices = settings?.options.tts_voices || [
    "JBFqnCBsd6RMkjVDRZzb",
    "EXAVITQu4vr4xnSDxMaL",
    "IKne3meq5aSn9XLyUdCD",
    "en-IN-NeerjaNeural",
    "ml-IN-SobhanaNeural",
  ];

  const handleToggleRecord = async () => {
    setError(null);
    if (!recorder.isRecording) {
      await recorder.startRecording();
      return;
    }
    const recorded = await recorder.stopRecording();
    if (recorded) {
      setWavBlob(recorded);
      setWavLabel(`Browser Mic Recording (${(recorded.size / 1024).toFixed(1)} KB WAV)`);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".wav") && file.type !== "audio/wav") {
      setError("Please select a valid .wav audio file.");
      return;
    }
    setWavBlob(file);
    setWavLabel(`${file.name} (${(file.size / 1024).toFixed(1)} KB)`);
  };

  const handleRunTranscribe = async () => {
    if (!wavBlob) return;
    setError(null);
    setBusyStep("transcribe");
    try {
      const res = await api.transcribeWav(wavBlob, languageHint || undefined);
      setTranscript(res.transcript);
      setTimings({ stt: res.processing_ms });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Speech recognition failed.");
    } finally {
      setBusyStep(null);
    }
  };

  const handleRunFullPipeline = async () => {
    if (!wavBlob) return;
    setError(null);
    setBusyStep("pipeline");
    try {
      const res = await api.askVoiceLab({
        wavBlob,
        sessionId: `voicelab-${Date.now().toString(36)}`,
        voice: selectedVoice,
        language: languageHint || undefined,
      });
      setTranscript(res.transcript);
      setAiReply(res.answer);
      setTtsText(res.answer);
      setTimings({
        stt: res.stt_ms,
        llm: res.llm_ms,
        tts: res.tts_ms,
        total: res.processing_ms,
      });
      const url = base64PcmToWavUrl(res.pcm_base64, 16000, 1);
      setGeneratedAudioUrl(url);
      onActivityCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Full voice pipeline failed.");
    } finally {
      setBusyStep(null);
    }
  };

  const handleTestAiFromTranscript = async () => {
    const prompt = transcript.trim();
    if (!prompt) return;
    setError(null);
    setBusyStep("ai");
    try {
      const res = await api.sendChat({
        session_id: `voicelab-text-${Date.now().toString(36)}`,
        message: prompt,
        device_id: "voice-lab",
      });
      setAiReply(res.response);
      setTtsText(res.response);
      setTimings((prev) => ({ ...prev, llm: res.processing_ms }));
      onActivityCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI chat request failed.");
    } finally {
      setBusyStep(null);
    }
  };

  const handleSynthesizeSpeech = async () => {
    const text = ttsText.trim();
    if (!text) return;
    setError(null);
    setBusyStep("tts");
    try {
      const { pcmBuffer, processingMs } = await api.synthesizeSpeechPcm({
        text,
        voice: selectedVoice,
        emotion: selectedEmotion,
      });
      const url = rawPcmBytesToWavUrl(pcmBuffer, 16000, 1);
      setGeneratedAudioUrl(url);
      setTimings((prev) => ({ ...prev, tts: processingMs }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Text to speech failed.");
    } finally {
      setBusyStep(null);
    }
  };

  return (
    <div ref={pageRef} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <HudIconBadge icon={AudioWaveform} tone="blue" />
          <div>
            <p className="hud-kicker">Acoustic & Expressive Studio</p>
            <AnimatedText
              text="VOICE SYNTHESIS"
              as="h2"
              mode="chars"
              className="mt-0.5 text-xl font-bold tracking-wider text-white sm:text-2xl"
            />
            <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
              Test WAV speech recognition, bilingual English/Malayalam replies, and 16 kHz mono PCM output.
            </p>
          </div>
        </div>
      </div>

      {(error || recorder.error) && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error || recorder.error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Acoustic Input & Speech-to-Text */}
        <div className="hud-card glass-panel space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HudIconBadge icon={Mic} tone="blue" size="sm" />
              <h3 className="text-sm font-semibold text-white">01 · Acoustic Input & STT</h3>
            </div>
            <select
              aria-label="Language hint"
              value={languageHint}
              onChange={(e) => setLanguageHint(e.target.value)}
              className="rounded-xl border border-white/10 bg-[#121625] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-violet-400/50 focus:outline-none"
            >
              <option value="">Auto (EN / ML)</option>
              <option value="en">English (en)</option>
              <option value="ml">Malayalam (ml)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleToggleRecord()}
              className={
                recorder.isRecording
                  ? "btn-secondary border-rose-500/60 bg-rose-500/15 text-rose-200"
                  : "btn-primary"
              }
            >
              {recorder.isRecording ? (
                <>
                  <Square className="h-4 w-4 fill-current" />
                  <span>Stop ({recorder.durationSec.toFixed(1)}s)</span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4" />
                  <span>Record Mic</span>
                </>
              )}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".wav,audio/wav"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary"
            >
              <Upload className="h-4 w-4" />
              <span>Upload WAV</span>
            </button>
          </div>

          {recorder.isRecording && (
            <div className="space-y-1.5 rounded-xl border border-blue-500/30 bg-blue-500/10 p-3">
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 transition-all duration-100"
                  style={{ width: `${Math.round(recorder.audioLevel * 100)}%` }}
                />
              </div>
              <p className="font-mono text-[11px] text-sky-300">
                Capturing 16 kHz mono WAV buffer...
              </p>
            </div>
          )}

          {wavLabel && (
            <div className="glass-subpanel flex items-center gap-2.5 px-3 py-2.5 text-xs text-zinc-200">
              <FileAudio className="h-4 w-4 shrink-0 text-blue-400" />
              <span className="truncate font-mono">{wavLabel}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={!wavBlob || busyStep !== null}
              onClick={() => void handleRunTranscribe()}
              className="btn-secondary"
            >
              <span>{busyStep === "transcribe" ? "Decoding..." : "Decode STT"}</span>
            </button>
            <button
              type="button"
              disabled={!wavBlob || busyStep !== null}
              onClick={() => void handleRunFullPipeline()}
              className="btn-primary"
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {busyStep === "pipeline" ? "Running Pipeline..." : "Run Full Pipeline"}
              </span>
            </button>
          </div>

          <div className="space-y-2 pt-1">
            <label className="block text-xs font-medium text-zinc-400">
              Recognized Transcript (editable)
            </label>
            <textarea
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Speech transcript will appear here..."
              className="input-field resize-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-zinc-400">
                {timings.stt !== undefined ? `STT: ${timings.stt} ms` : "Awaiting audio"}
                {timings.total !== undefined ? ` · Total: ${timings.total} ms` : ""}
              </span>
              <button
                type="button"
                disabled={!transcript.trim() || busyStep !== null}
                onClick={() => void handleTestAiFromTranscript()}
                className="btn-secondary text-xs"
              >
                {busyStep === "ai" ? "Thinking..." : "Send to AI"}
              </button>
            </div>
          </div>

          {aiReply && (
            <div className="glass-subpanel p-3.5">
              <p className="hud-kicker">Neural Response</p>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-100">{aiReply}</p>
            </div>
          )}
        </div>

        {/* Expressive TTS & PCM Synthesizer */}
        <div className="hud-card glass-panel space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HudIconBadge icon={Volume2} tone="violet" size="sm" />
              <h3 className="text-sm font-semibold text-white">02 · Expressive TTS & PCM</h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select Emotion"
                value={selectedEmotion}
                onChange={(e) => setSelectedEmotion(e.target.value)}
                className="rounded-xl border border-violet-400/35 bg-[#121625] px-2.5 py-1.5 text-xs font-medium text-violet-200 focus:border-violet-400 focus:outline-none"
              >
                {EMOTION_OPTIONS.map((emo) => (
                  <option key={emo.value} value={emo.value}>
                    Mood: {emo.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select TTS voice"
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value)}
                className="max-w-[160px] rounded-xl border border-white/10 bg-[#121625] px-2.5 py-1.5 text-xs font-medium text-zinc-100 focus:border-violet-400 focus:outline-none"
              >
                {voices.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {SAMPLE_PROMPTS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setTtsText(preset.text);
                  setSelectedEmotion(preset.emotion);
                }}
                className="rounded-xl border border-white/10 bg-[#14192A] px-2.5 py-1 text-xs text-zinc-300 transition hover:border-violet-400/45 hover:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500">Cue tags:</span>
            {AUDIO_TAG_CHIPS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setTtsText((prev) => `${prev.trim()} ${tag}`.trim())}
                className="rounded-lg border border-blue-500/25 bg-blue-500/10 px-2 py-0.5 font-mono text-[11px] text-blue-300 transition hover:border-blue-400/50 hover:text-white"
              >
                {tag}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Synthesis Script (English or Malayalam)
            </label>
            <textarea
              rows={4}
              value={ttsText}
              onChange={(e) => setTtsText(e.target.value)}
              placeholder="Enter English or Malayalam text to convert to 16 kHz mono s16le PCM..."
              className="input-field resize-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs text-zinc-400">
              {timings.tts !== undefined ? `TTS + PCM: ${timings.tts} ms` : "16 kHz Mono s16le"}
            </span>
            <button
              type="button"
              disabled={!ttsText.trim() || busyStep !== null}
              onClick={() => void handleSynthesizeSpeech()}
              className="btn-primary"
            >
              <Volume2 className="h-4 w-4" />
              <span>{busyStep === "tts" ? "Synthesizing..." : "Render PCM Audio"}</span>
            </button>
          </div>

          {generatedAudioUrl ? (
            <div className="glass-subpanel space-y-2.5 p-4">
              <div className="flex items-center justify-between text-xs text-zinc-300">
                <span className="inline-flex items-center gap-1.5 font-medium text-violet-200">
                  <Play className="h-3.5 w-3.5" />
                  <span>16 kHz Mono PCM Output</span>
                </span>
                <a
                  href={generatedAudioUrl}
                  download="ultron_ai_16k_mono.wav"
                  className="font-mono text-blue-300 underline-offset-2 hover:underline"
                >
                  Export WAV
                </a>
              </div>
              <audio controls src={generatedAudioUrl} className="w-full" />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-xs text-zinc-400">
              Render speech or execute the voice pipeline to audition the exact 16 kHz mono PCM stream sent to your ESP32-C3 amplifier.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
