import { pcmToWav, deriveSampleRate } from "../src/output/tts.js";
import { buildTranslateParams, resolveBergamotPair, TTS_SPEAKABLE } from "../src/output/translate.js";

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log(`   ${m}`); } else console.log(`   ${m}`); };

console.log("=== Part A, deterministic (no model) ===");
const wav = pcmToWav([0, 0.5, -0.5, 1, -1], 24000);
ok(wav.slice(0, 4).toString() === "RIFF" && wav.slice(8, 12).toString() === "WAVE", "pcmToWav emits a RIFF/WAVE header");
ok(wav.readUInt32LE(24) === 24000 && wav.readUInt16LE(34) === 16 && wav.readUInt16LE(22) === 1, "fmt: 24kHz · 16-bit · mono");
ok(wav.length === 44 + 5 * 2, "byte length = 44-byte header + 2 bytes/sample");
ok(wav.readInt16LE(44 + 3 * 2) === 32767 && wav.readInt16LE(44 + 4 * 2) === -32767, "float [-1,1] scaled to full-scale int16");
const wav2 = pcmToWav([1000, -2000, 30000], 16000);
ok(wav2.readInt16LE(44) === 1000 && wav2.readUInt32LE(24) === 16000, "already-int16 PCM passes through unscaled");
ok(deriveSampleRate({ audioDuration: 2, totalSamples: 88200 }) === 44100, "deriveSampleRate = totalSamples/audioDuration (88200/2)");
ok(deriveSampleRate(undefined, 22050) === 22050, "deriveSampleRate falls back without stats");
const llm = buildTranslateParams({ modelId: "m", text: "hi", to: "es", from: "en", context: "c", modelType: "llm" });
ok(llm.modelType === "llm" && llm.to === "es" && llm.from === "en" && llm.context === "c" && llm.stream === false, "LLM params carry to/from/context");
const nmt = buildTranslateParams({ modelId: "m", text: "hi", to: "es", from: "en", modelType: "nmt" });
ok(nmt.modelType === "nmt" && nmt.to === undefined && nmt.from === undefined, "NMT params omit to/from (pair baked into the model)");
ok(resolveBergamotPair("en", "es").name === "BERGAMOT_EN_ES", "resolveBergamotPair('en','es') -> BERGAMOT_EN_ES");
ok(TTS_SPEAKABLE.includes("es") && TTS_SPEAKABLE.includes("en") && !TTS_SPEAKABLE.includes("zz"), "Supertonic speakable langs (en/es/fr/ko/pt)");

if (!process.argv.includes("--no-model")) {
  console.log("\n=== Part B, real translate + TTS (skips if models not cached) ===");
  const { prepareIdentity } = await import("../src/identity/launch.js");
  prepareIdentity("handout-test");
  const { shutdown } = await import("../src/sdk/qvac.js");
  const { produceHandout } = await import("../src/output/handout.js");
  const SAMPLE = "Your symptoms may be serious. Please go to a clinic now. This tool is for research and education only, it is not a medical device. Always consult a qualified clinician.";
  const to = process.env.HANDOUT_LANG || "es";
  try {
    const h = await produceHandout({ handout: SAMPLE, to, speak: true, outDir: "audit", stamp: "test" });
    ok(h.translated && h.translated.length > 0, `translated -> [${h.to}] "${(h.translated || "").slice(0, 56)}..."`);
    ok(!!h.audioPath, `spoke handout -> ${h.audioPath} (${h.audioSeconds}s @ ${h.sampleRate}Hz, lang ${h.spokenLang})`);
  } catch (e) {
    const msg = String(e?.message ?? e);
    if (/MODEL_LOAD_FAILED|REQUEST_TIMEOUT|timed out|no Bergamot model|not found/i.test(msg)) {
      console.log(`    real translate/TTS skipped (${msg.slice(0, 72)}), run pull-models on a networked box`);
    } else { console.error("   Part B error:", e?.stack ?? e); fails++; }
  } finally { await shutdown(); }
}

console.log(fails === 0 ? "\n handout output OK" : `\n ${fails} failure(s)`);
process.exit(fails === 0 ? 0 : 1);
