/**
 * Client-side WAV encoding & raw 16 kHz mono signed 16-bit PCM decoding helpers.
 * Converts browser microphone AudioBuffer into genuine RIFF/WAVE 16kHz mono PCM WAV
 * so the backend validates and processes browser audio identically to ESP32 audio,
 * and converts raw s16le PCM responses from /api/robot/text-to-speech back to playable WAV.
 */

export function encodePcm16ToWavBlob(
  samples: Int16Array,
  sampleRate = 16000,
  numChannels = 1
): Blob {
  const byteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + byteLength);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + byteLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, byteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(offset, samples[i], true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export function rawPcmBytesToWavUrl(
  pcmBytes: ArrayBuffer,
  sampleRate = 16000,
  numChannels = 1
): string {
  const evenLength = pcmBytes.byteLength - (pcmBytes.byteLength % 2);
  const int16 = new Int16Array(pcmBytes.slice(0, evenLength));
  const wavBlob = encodePcm16ToWavBlob(int16, sampleRate, numChannels);
  return URL.createObjectURL(wavBlob);
}

export function base64PcmToWavUrl(
  base64Pcm: string,
  sampleRate = 16000,
  numChannels = 1
): string {
  const binary = atob(base64Pcm);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return rawPcmBytesToWavUrl(bytes.buffer, sampleRate, numChannels);
}

export function downsampleFloat32ToInt16(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000
): Int16Array {
  if (inputSampleRate === targetSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Int16Array(outputLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < outputLength) {
    const nextOffsetBuffer = Math.min(
      input.length,
      Math.round((offsetResult + 1) * ratio)
    );
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      accum += input[i];
      count += 1;
    }
    const avg = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, avg));
    result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }

  return result;
}
