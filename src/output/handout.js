import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { runTranslate, TTS_SPEAKABLE } from "./translate.js";
import { runTTS } from "./tts.js";

const XLATE_CONTEXT = "Clinical triage patient handout; preserve the medical meaning and the safety disclaimer.";

export async function produceHandout({ handout, to = null, speak = false, from = "en", speakLang, outDir = "audit", stamp, onProgress } = {}) {
  if (!handout || !String(handout).trim()) throw new Error("produceHandout: empty handout");
  const out = { original: handout, translated: null, to: to || null, audioPath: null, spokenLang: null, audioSeconds: null, sampleRate: null, provenance: "handout" };

  if (to && to !== from) {
    const t = await runTranslate({ text: handout, to, from, context: XLATE_CONTEXT, onProgress });
    out.translated = t.text;
  }

  if (speak) {
    const lang = speakLang || (to && TTS_SPEAKABLE.includes(to) ? to : "en");
    const text = lang === to && out.translated ? out.translated : handout;
    mkdirSync(outDir, { recursive: true });
    const file = join(outDir, `handout-${stamp ?? "out"}.wav`);
    const a = await runTTS({ text, language: lang, outPath: file, onProgress });
    out.audioPath = a.outPath; out.spokenLang = lang; out.audioSeconds = a.durationSec; out.sampleRate = a.sampleRate;
  }
  return out;
}
