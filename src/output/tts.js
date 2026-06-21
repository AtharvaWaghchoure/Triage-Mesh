import { writeFileSync } from "node:fs";
import { loadModel, unloadModel, textToSpeech } from "../sdk/qvac.js";
import { MODELS } from "../models.js";

const DEFAULT_SR = Number(process.env.TTS_SR || 44100);

export function deriveSampleRate(stats, fallback = DEFAULT_SR) {
  const d = stats?.audioDuration, n = stats?.totalSamples;
  if (d && n && d > 0) return Math.round(n / d);
  return fallback;
}

export function pcmToWav(samples, sampleRate = DEFAULT_SR, { channels = 1 } = {}) {
  const n = samples.length;
  let maxAbs = 0;
  for (let i = 0; i < n; i++) { const a = Math.abs(samples[i]); if (a > maxAbs) maxAbs = a; }
  const isFloat = maxAbs <= 1.5;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22); buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28); buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    let s = isFloat ? Math.max(-1, Math.min(1, samples[i])) * 32767 : samples[i];
    s = Math.max(-32768, Math.min(32767, Math.round(s)));
    buf.writeInt16LE(s, 44 + i * 2);
  }
  return buf;
}

export async function runTTS({ text, outPath, modelSrc = MODELS.tts, language = "en", voice, sampleRate, useGPU = false, onProgress } = {}) {
  if (!text || !String(text).trim()) throw new Error("runTTS: empty text");
  const modelId = await loadModel({
    modelSrc,
    modelConfig: { ttsEngine: "supertonic", language, ...(voice ? { voice } : {}), useGPU },
    onProgress,
  });
  try {
    const run = textToSpeech({ modelId, text: String(text), stream: false });
    const samples = (await run.buffer) || [];
    let stats; try { stats = await run.stats; } catch { }
    try { await run.done; } catch { }
    const sr = sampleRate || deriveSampleRate(stats);
    const wav = pcmToWav(samples, sr);
    if (outPath) writeFileSync(outPath, wav);
    return { outPath: outPath || null, samples: samples.length, sampleRate: sr, durationSec: Number((samples.length / sr).toFixed(2)), wav, provenance: "tts" };
  } finally {
    await unloadModel({ modelId }).catch(() => {});
  }
}
