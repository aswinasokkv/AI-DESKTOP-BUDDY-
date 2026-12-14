import { useRef, useState } from "react";
import { FileAudio, Mic, Play, Sparkles, Square, Upload, Volume2 } from "lucide-react";
import { AnimatedIcon } from "../components/AnimatedIcon";
import { AnimatedText } from "../components/AnimatedText";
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
    label: "Excited",
    text: "[excited] Hi, ready to roll! What are we creating today?",
    emotion: "excited",
  },
  {
    label: "Playful",
    text: "[playfully] Guess what? [chuckles] My voice modulation is dialed in!",
    emotion: "playful",
  },
  {
    label: "Malayalam",
    text: "[warmly] നമസ്കാരം! ഇന്ന് ഞാൻ നിങ്ങൾക്ക് എന്ത് സഹായമാണ് ചെയ്യേണ്ടത്?",
    emotion: "warm",
  },
  {
    label: "Whisper",
    text: "[whispers] Everything on the desk is quiet. Ready when you are.",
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
      setWavLabel(`Mic Recording (${(recorded.size / 1024).toFixed(1)} KB WAV)`);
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
    <div ref={pageRef} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <AnimatedText
            text="Voice Lab"
            as="h2"
            mode="words"
            className="font-display text-xl font-semibold text-white"
          />
          <p className="text-xs text-zinc-400 sm:text-sm">
            Test WAV transcription, English/Malayalam replies, and 16 kHz mono PCM output.
          </p>
        </div>
      </div>

      {(error || recorder.error) && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 sm:text-sm"
        >
          {error || recorder.error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Card 1: Audio Capture & Speech-to-Text */}
        <div className="hud-card glass-panel space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-medium text-white">Capture & Recognition</h3>
            <select
              aria-label="Language hint"
              value={languageHint}
              onChange={(e) => setLanguageHint(e.target.value)}
              className="rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 text-xs text-zinc-200 focus:border-purple-300/40 focus:outline-none"
            >
              <option value="" className="bg-[#111017]">Auto (EN / ML)</option>
              <option value="en" className="bg-[#111017]">English</option>
              <option value="ml" className="bg-[#111017]">Malayalam</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleToggleRecord()}
              className={
                recorder.isRecording
                  ? "btn-secondary border-rose-400/50 bg-rose-500/15 text-rose-200"
                  : "btn-primary"
              }
            >
              {recorder.isRecording ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop ({recorder.durationSec.toFixed(1)}s)</span>
                </>
              ) : (
                <>
                  <AnimatedIcon icon={Mic} mode="pulse" className="h-4 w-4" />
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
            <div className="space-y-1.5 rounded-2xl border border-purple-300/20 bg-purple-400/10 p-3">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[#DFC5FE] transition-all duration-100"
                  style={{ width: `${Math.round(recorder.audioLevel * 100)}%` }}
                />
              </div>
              <p className="font-mono text-[11px] text-[#DFC5FE]">Capturing 16 kHz mono WAV...</p>
            </div>
          )}

          {wavLabel && (
            <div className="glass-subpanel flex items-center gap-2.5 px-3.5 py-2.5 text-xs text-zinc-200">
              <FileAudio className="h-4 w-4 shrink-0 text-[#C4A7E7]" />
              <span className="truncate font-mono">{wavLabel}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!wavBlob || busyStep !== null}
              onClick={() => void handleRunTranscribe()}
              className="btn-secondary"
            >
              <span>{busyStep === "transcribe" ? "Transcribing..." : "Test STT"}</span>
            </button>
            <button
              type="button"
              disabled={!wavBlob || busyStep !== null}
              onClick={() => void handleRunFullPipeline()}
              className="btn-primary"
            >
              <AnimatedIcon icon={Sparkles} mode="tilt" className="h-4 w-4" />
              <span>
                {busyStep === "pipeline" ? "Running Pipeline..." : "Run Voice Pipeline"}
              </span>
            </button>
          </div>

          <div className="space-y-2 pt-1">
            <label className="block text-xs font-medium text-zinc-400">
              Recognized Transcript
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
                {timings.stt !== undefined ? `STT: ${timings.stt} ms` : "Awaiting WAV"}
                {timings.total !== undefined ? ` · Total: ${timings.total} ms` : ""}
              </span>
              <button
                type="button"
                disabled={!transcript.trim() || busyStep !== null}
                onClick={() => void handleTestAiFromTranscript()}
                className="btn-secondary text-xs"
              >
                {busyStep === "ai" ? "Thinking..." : "Test AI"}
              </button>
            </div>
          </div>

          {aiReply && (
            <div className="glass-subpanel p-3.5">
              <p className="text-[11px] font-medium text-[#C4A7E7]">AI Response</p>
              <p className="mt-1 text-sm leading-relaxed text-zinc-100">{aiReply}</p>
            </div>
          )}
        </div>

        {/* Card 2: Text-to-Speech & PCM Playback */}
        <div className="hud-card glass-panel afterglow-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-medium text-white">Voice & Emotion</h3>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select Emotion"
                value={selectedEmotion}
                onChange={(e) => setSelectedEmotion(e.target.value)}
                className="rounded-full border border-purple-300/25 bg-[#16141F] px-3 py-1 text-xs text-[#DFC5FE] focus:outline-none"
              >
                {EMOTION_OPTIONS.map((emo) => (
                  <option key={emo.value} value={emo.value} className="bg-[#111017]">
                    {emo.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select TTS voice"
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value)}
                className="max-w-[150px] rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 text-xs text-zinc-200 focus:outline-none"
              >
                {voices.map((v) => (
                  <option key={v} value={v} className="bg-[#111017]">
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_PROMPTS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setTtsText(preset.text);
                  setSelectedEmotion(preset.emotion);
                }}
                className="rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs text-zinc-300 transition hover:border-purple-300/35 hover:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {AUDIO_TAG_CHIPS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setTtsText((prev) => `${prev.trim()} ${tag}`.trim())}
                className="rounded-full border border-purple-300/20 bg-purple-400/10 px-2.5 py-0.5 font-mono text-[11px] text-[#DFC5FE] transition hover:border-purple-300/45"
              >
                {tag}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Speech Input (English or Malayalam)
            </label>
            <textarea
              rows={4}
              value={ttsText}
              onChange={(e) => setTtsText(e.target.value)}
              placeholder="Enter text to synthesize..."
              className="input-field resize-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs text-zinc-400">
              {timings.tts !== undefined ? `TTS: ${timings.tts} ms` : "16 kHz Mono s16le"}
            </span>
            <button
              type="button"
              disabled={!ttsText.trim() || busyStep !== null}
              onClick={() => void handleSynthesizeSpeech()}
              className="btn-primary"
            >
              <AnimatedIcon icon={Volume2} mode="pulse" className="h-4 w-4" />
              <span>{busyStep === "tts" ? "Generating..." : "Generate Speech"}</span>
            </button>
          </div>

          {generatedAudioUrl ? (
            <div className="glass-subpanel space-y-2 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#DFC5FE]">
                  <Play className="h-3.5 w-3.5" />
                  <span>16 kHz Mono PCM Output</span>
                </span>
                <a
                  href={generatedAudioUrl}
                  download="ultron_16k_mono.wav"
                  className="font-mono text-zinc-300 hover:text-white"
                >
                  Download
                </a>
              </div>
              <audio controls src={generatedAudioUrl} className="w-full" />
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-white/[0.08] p-5 text-center text-xs text-zinc-400">
              Generate speech or run the voice pipeline to audition the exact audio sent to your ESP32-C3 speaker.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
