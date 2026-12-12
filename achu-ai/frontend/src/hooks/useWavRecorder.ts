import { useCallback, useEffect, useRef, useState } from "react";
import { downsampleFloat32ToInt16, encodePcm16ToWavBlob } from "../services/audioUtils";

interface UseWavRecorderResult {
  isRecording: boolean;
  durationSec: number;
  audioLevel: number;
  error: string | null;
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<Blob | null>;
  clearError: () => void;
}

export function useWavRecorder(): UseWavRecorderResult {
  const [isRecording, setIsRecording] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);

  const cleanupMedia = useCallback(async () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      try {
        await audioCtxRef.current.close();
      } catch {
        // ignore close errors
      }
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      void cleanupMedia();
    };
  }, [cleanupMedia]);

  const startRecording = useCallback(async () => {
    setError(null);
    chunksRef.current = [];
    setDurationSec(0);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError("Browser microphone capture requires HTTPS or localhost.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      sampleRateRef.current = ctx.sampleRate;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (event) => {
        const channelData = event.inputBuffer.getChannelData(0);
        chunksRef.current.push(new Float32Array(channelData));

        let sumSq = 0;
        for (let i = 0; i < channelData.length; i += 1) {
          sumSq += channelData[i] * channelData[i];
        }
        const rms = Math.sqrt(sumSq / channelData.length);
        setAudioLevel(Math.min(1, rms * 4.5));
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      startedAtRef.current = Date.now();
      timerRef.current = window.setInterval(() => {
        setDurationSec((Date.now() - startedAtRef.current) / 1000);
      }, 100);

      setIsRecording(true);
    } catch (err) {
      await cleanupMedia();
      const message = err instanceof Error ? err.message : "Microphone access denied.";
      setError(`Could not access microphone: ${message}`);
    }
  }, [cleanupMedia]);

  const stopRecording = useCallback(async (): Promise<Blob | null> => {
    setIsRecording(false);
    await cleanupMedia();

    const chunks = chunksRef.current;
    chunksRef.current = [];
    if (chunks.length === 0) {
      setError("No audio was captured. Please try speaking again.");
      return null;
    }

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const int16 = downsampleFloat32ToInt16(merged, sampleRateRef.current, 16000);
    return encodePcm16ToWavBlob(int16, 16000, 1);
  }, [cleanupMedia]);

  return {
    isRecording,
    durationSec,
    audioLevel,
    error,
    startRecording,
    stopRecording,
    clearError: () => setError(null),
  };
}
