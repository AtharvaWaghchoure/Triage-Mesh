import { resolve } from "node:path";
import { prepareIdentity } from "../src/identity/launch.js";
prepareIdentity("puller");
const { loadModel, unloadModel, shutdown, qvac } = await import("../src/sdk/qvac.js");
const { MODELS } = await import("../src/models.js");

const LLM = { modelConfig: { ctx_size: 4096 } };
const TARGETS = [
  { group: "dev",       name: "tiny",                src: MODELS.tiny,           opts: LLM },
  { group: "dev",       name: "small",               src: MODELS.small,          opts: LLM },
  { group: "dev",       name: "fallback",            src: MODELS.fallback,       opts: LLM },
  { group: "reasoning", name: "medpsy-4b",           src: process.env.QVAC_MEDPSY_SRC ? resolve(process.env.QVAC_MEDPSY_SRC) : null, opts: { modelType: "llamacpp-completion", ...LLM }, hint: "set QVAC_MEDPSY_SRC=<MedPsy-4B gguf>" },
  { group: "reasoning", name: "medgemma-4b (base)",  src: MODELS.medgemma,       opts: LLM },
  { group: "rag",       name: "embeddings GTE",      src: MODELS.embeddings,     opts: {} },
  { group: "rag",       name: "embeddings Gemma",    src: MODELS.embeddingsSmall, opts: {} },
  { group: "intake",    name: "ocr (Latin+CRAFT)",   src: MODELS.ocr,            opts: { modelConfig: { langList: ["en"], useGPU: process.env.OCR_GPU === "1" } } },
  { group: "intake",    name: "stt Parakeet-TDT",    src: MODELS.sttTranscribe,  opts: { modelType: "parakeet-transcription" } },
  { group: "intake",    name: "stt Sortformer",      src: MODELS.sttDiarize,     opts: {} },
  { group: "output",    name: "translate EN->ES (Bergamot)", src: qvac.BERGAMOT_EN_ES, opts: { modelType: "nmt", modelConfig: { engine: "Bergamot", from: "en", to: "es" } }, hint: "Bergamot EN->ES pair (demo handout language)" },
  { group: "output",    name: "tts Supertonic",      src: MODELS.tts,            opts: { modelConfig: { ttsEngine: "supertonic", language: "en" } } },
];

const only = (process.env.ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const group = process.env.GROUP || "";
const targets = TARGETS.filter((t) =>
  (!only.length || only.some((o) => t.name.includes(o))) && (!group || t.group === group));

const results = [];
for (const t of targets) {
  if (!t.src) { console.log(`  ${t.name}, skipped (${t.hint})`); results.push({ ...t, status: "skip", ms: 0 }); continue; }
  process.stdout.write(` ${t.group}/${t.name} ... `);
  let lastPct = -1;
  const t0 = performance.now();
  try {
    const modelId = await loadModel({
      modelSrc: t.src, ...t.opts,
      onProgress: (p) => { const pct = Math.floor(p?.percentage ?? 0); if (pct !== lastPct) { lastPct = pct; process.stdout.write(`\r ${t.group}/${t.name} ... ${pct}%   `); } },
    });
    const ms = Math.round(performance.now() - t0);
    await unloadModel({ modelId }).catch(() => {});
    console.log(`\r ${t.group}/${t.name}, cached (${(ms / 1000).toFixed(1)}s)            `);
    results.push({ ...t, status: "ok", ms });
  } catch (e) {
    const msg = String(e?.message ?? e);
    const gated = /MODEL_LOAD_FAILED|REQUEST_TIMEOUT|timed out|not found/i.test(msg);
    console.log(`\r${gated ? "" : ""} ${t.group}/${t.name}, ${gated ? "unavailable here (registry/network)" : "FAILED: " + msg.slice(0, 60)}   `);
    results.push({ ...t, status: gated ? "skip" : "fail", ms: 0 });
  }
}

await shutdown();
const okN = results.filter((r) => r.status === "ok").length;
const failN = results.filter((r) => r.status === "fail").length;
console.log(`\n── pull summary ── cached ${okN}/${results.length} · skipped ${results.filter((r) => r.status === "skip").length} · failed ${failN}`);
results.forEach((r) => console.log(`  ${r.status === "ok" ? "" : r.status === "fail" ? "" : " "} ${r.group.padEnd(9)} ${r.name.padEnd(22)} ${r.status === "ok" ? (r.ms / 1000).toFixed(1) + "s" : r.status}`));
process.exit(failN > 0 ? 1 : 0);
