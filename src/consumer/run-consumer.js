import { readFileSync, existsSync } from "node:fs";
import { prepareIdentity } from "../identity/launch.js";
import { selectGuidelines } from "./grounding.js";
import { intake } from "../intake/index.js";
import { CASES, DEFAULT_CASE } from "../cases.js";
import { sdqToText, buildTriagePrompt } from "../hub/schema.js";
import { createAuditLog, promptHash } from "../privacy/audit.js";
import { createByteCounter, scanSockets } from "../privacy/bytecounter.js";

const id = prepareIdentity(process.env.CONSUMER ? `consumer-${process.env.CONSUMER}` : "consumer");
const { connectToHub, disconnect } = await import("./client.js");
const { triage } = await import("../hub/reason.js");
const { loadModel, unloadModel, shutdown } = await import("../sdk/qvac.js");
const { MODELS, llmModelType } = await import("../models.js");

const caseName = process.env.CASE || DEFAULT_CASE;
let sdq, intakeReport = null;
if (process.env.OCR_FILE) {
  const { runOCR } = await import("../intake/ocr.js");
  let raw;
  try {
    const o = await runOCR({ imagePath: process.env.OCR_FILE, useGPU: process.env.OCR_GPU === "1" });
    console.log(`\n=== on-device OCR · ${o.blocks.length} blocks · mean conf ${o.confidence} ===`);
    raw = o.text;
  } catch (err) {
    console.error(`OCR failed for ${process.env.OCR_FILE}: ${err?.message ?? err}`);
    console.error("  (the OCR model must be pulled/cached on this device, see scripts/ocr-test.js)");
    process.exit(1);
  }
  intakeReport = intake(raw);
  sdq = intakeReport.sdq;
  if (!intakeReport.valid) { console.error(`Intake (OCR) produced an invalid SDQ: ${intakeReport.errors.join("; ")}`); process.exit(1); }
} else if (process.env.AUDIO_FILE) {
  const { runSTT } = await import("../intake/stt.js");
  let raw;
  try {
    const s = await runSTT({ audioPath: process.env.AUDIO_FILE, diarize: process.env.DIARIZE === "1" });
    console.log(`\n=== on-device STT · ${s.segments?.length ? s.segments.length + " speaker turn(s)" : "transcript"} ===`);
    raw = s.text;
  } catch (err) {
    console.error(`STT failed for ${process.env.AUDIO_FILE}: ${err?.message ?? err}`);
    console.error("  (the Parakeet model must be pulled/cached on this device, see scripts/stt-test.js)");
    process.exit(1);
  }
  intakeReport = intake(raw);
  sdq = intakeReport.sdq;
  if (!intakeReport.valid) { console.error(`Intake (STT) produced an invalid SDQ: ${intakeReport.errors.join("; ")}`); process.exit(1); }
} else if (process.env.INTAKE_FILE || process.env.INTAKE) {
  const raw = process.env.INTAKE_FILE ? readFileSync(process.env.INTAKE_FILE, "utf8") : process.env.INTAKE;
  intakeReport = intake(raw);
  sdq = intakeReport.sdq;
  if (!intakeReport.valid) {
    console.error(`Intake produced an invalid SDQ: ${intakeReport.errors.join("; ")}`);
    process.exit(1);
  }
} else if (process.env.CASE_FILE) {
  sdq = JSON.parse(readFileSync(process.env.CASE_FILE, "utf8"));
} else if (CASES[caseName]) {
  sdq = CASES[caseName];
} else {
  console.error(`Unknown CASE "${caseName}". Options: ${Object.keys(CASES).join(", ")}  (or CASE_FILE= / INTAKE= / INTAKE_FILE=)`);
  process.exit(1);
}

const hubKey = (process.env.HUB_KEY
  || (existsSync("keys/hub.pub") ? readFileSync("keys/hub.pub", "utf8").trim() : "")).trim();
if (!hubKey) {
  console.error("No Hub key. Start the Hub (`npm run hub`) first, or pass HUB_KEY=<hex>.");
  process.exit(1);
}

const modelKey = process.env.MODEL || "tiny";
const modelSrc = process.env.QVAC_MEDPSY_SRC || MODELS[modelKey];
const modelLabel = process.env.QVAC_MEDPSY_SRC ? "MedPsy (delegated)" : `${modelKey} (delegated, dev)`;
const fallbackKey = process.env.FALLBACK_MODEL || (process.env.QVAC_MEDPSY_SRC ? "fallback" : modelKey);
const fallbackSrc = process.env.QVAC_FALLBACK_SRC || MODELS[fallbackKey];
const fallbackLabel = process.env.QVAC_FALLBACK_SRC ? "MedPsy-1.7B" : fallbackKey;

const audit = createAuditLog(process.env.AUDIT_FILE || "audit/consumer.jsonl");
const bytes = createByteCounter();

if (intakeReport) {
  const summary = intakeReport.redactions.map((f) => `${f.type}x${f.count}`).join(", ") || "none";
  console.log(`\n=== on-device intake · PHI stripped BEFORE anything leaves the device ===`);
  console.log(`  redacted from note : ${summary}  (${intakeReport.redactionTotal} identifier(s))`);
  console.log(`  leaked into SDQ    : ${intakeReport.phiGuardScrubbed.length} ${intakeReport.phiGuardScrubbed.length === 0 ? "" : ""}`);
  const inj = intakeReport.injections?.length || 0;
  if (inj) console.log(`   injection attempt: ${inj} suspicious instruction(s), quarantined as data (${intakeReport.injections.map((x) => x.id).join(", ")})`);
  audit.event("intake", {
    redactions: intakeReport.redactions,
    redactionTotal: intakeReport.redactionTotal,
    leakedIntoSdq: intakeReport.phiGuardScrubbed.length,
    injections: inj,
  });
}

const references = selectGuidelines(sdq, 3);
const caseLabel = intakeReport ? "intake->SDQ" : caseName;
console.log(`\n=== CASE: ${caseLabel} (de-identified) ===\n${sdqToText(sdq)}`);
console.log(`\n=== local grounding · ${references.length} guideline ref(s) · no embed model ===`);
references.forEach((r) => console.log(`  - [${r.score}] ${r.text.slice(0, 84)}...`));
const promptText = buildTriagePrompt(sdq, references).map((m) => m.content).join("\n");

let tokens = 0, ttft = null, tier = "delegated", modelId = null, localId = null, result;
const t0 = performance.now();
const onToken = () => { if (ttft === null) ttft = Math.round(performance.now() - t0); tokens++; process.stdout.write("·"); };

try {
  console.log(`\n=== delegating MedPsy completion to Hub ${hubKey.slice(0, 16)}... ===`);
  const loadStart = performance.now();
  modelId = await connectToHub({
    providerPublicKey: hubKey, modelSrc,
    modelConfig: { ctx_size: Number(process.env.CTX || 4096) },
    fallbackToLocal: false,
    timeout: Number(process.env.TIMEOUT || 90000),
  });
  audit.event("model-load", { tier: "delegated", model: modelLabel, modelId, loadMs: Math.round(performance.now() - loadStart) });
  bytes.addPeerBytes(Buffer.byteLength(promptText, "utf8"));
  result = await triage({ modelId, sdq, references, onToken });
} catch (err) {
  if (process.env.FALLBACK === "1") {
    console.warn(`\n Hub unreachable (${err?.message ?? err}).\n  Falling back to LOCAL ${fallbackLabel}, DEGRADED, on-device only.`);
    tier = "local-fallback";
    tokens = 0; ttft = null;
    const loadStart = performance.now();
    localId = await loadModel({ modelSrc: fallbackSrc, ...llmModelType(fallbackSrc) });
    audit.event("model-load", { tier: "local-fallback", model: fallbackLabel, modelId: localId, loadMs: Math.round(performance.now() - loadStart) });
    result = await triage({ modelId: localId, sdq, references, onToken });
  } else {
    console.error(`\n Delegation failed: ${err?.message ?? err}`);
    console.error("  Check: Hub running? this device enrolled (npm run enroll)? same MODEL on both sides?");
    console.error("  Or run with FALLBACK=1 to answer locally on a small model.");
    const refused = /PEER_CONNECTION_FAILED|rejected|policy|found but/i.test(String(err?.message ?? err));
    audit.event("refused", { tier: "refused", hub: hubKey.slice(0, 16), byPolicy: refused, error: String(err?.message ?? err).slice(0, 140) });
    try { if (modelId) await disconnect(modelId); } catch {}
    await shutdown(); process.exit(1);
  }
}
const elapsed = Math.round(performance.now() - t0);

console.log(`\n\n=== TRIAGE · ${tier} · ${elapsed}ms · ttft ${ttft ?? "n/a"}ms · ${tokens} tok ===`);
console.log(JSON.stringify(result, null, 2));

bytes.assertNoCloud();
const ph = await promptHash(promptText);
const transport = (await scanSockets()).map((s) => s.peer);
console.log("\n=== privacy attestation ===");
console.log(`  cloud inference bytes : ${bytes.cloud}   ${bytes.cloud === 0 ? " 0-PHI-egress holds (no cloud inference API called)" : " VIOLATION"}`);
console.log(`  bytes to Hub peer     : ${bytes.peer}${tier === "delegated" ? "  (de-identified SDQ + public guideline text, E2E-encrypted)" : "  (none, answered on-device)"}`);
console.log(`  prompt hash           : ${ph}   (no PHI stored in the audit log)`);
console.log(`  our non-LAN sockets   : ${transport.length}${transport.length
  ? `  (P2P/DHT transport: ${transport.slice(0, 3).join(", ")}, encrypted, de-identified)`
  : "   none"}`);

audit.inference({
  tier, model: tier === "local-fallback" ? `${fallbackLabel} (local fallback)` : modelLabel,
  promptHash: ph, tokens, ttftMs: ttft,
  tps: tokens && elapsed ? Number((tokens / (elapsed / 1000)).toFixed(1)) : null,
  bytesToCloud: bytes.cloud, bytesToPeer: bytes.peer,
  citations: references.map((_, i) => `G${i + 1}`),
});

try { if (modelId) { await disconnect(modelId); audit.event("model-unload", { tier: "delegated", model: modelLabel, modelId }); } } catch {}
try { if (localId) { await unloadModel({ modelId: localId }); audit.event("model-unload", { tier: "local-fallback", model: fallbackLabel, modelId: localId }); } } catch {}

if (process.env.HANDOUT_LANG || process.env.SPEAK === "1") {
  try {
    const { produceHandout } = await import("../output/handout.js");
    const h = await produceHandout({
      handout: result.patient_handout || result.summary || "",
      to: process.env.HANDOUT_LANG || null,
      speak: process.env.SPEAK === "1",
      speakLang: process.env.SPEAK_LANG,
      outDir: "audit", stamp: Date.now(),
    });
    console.log("\n=== patient handout · produced on-device (translate/TTS never delegate) ===");
    if (h.translated) console.log(`  [${h.to}] ${h.translated}`);
    if (h.audioPath) console.log(`   ${h.spokenLang} · ${h.audioSeconds}s @ ${h.sampleRate}Hz -> ${h.audioPath}`);
    if (!h.translated && !h.audioPath) console.log("  (set HANDOUT_LANG=<lang> and/or SPEAK=1 to produce output)");
    audit.event("handout", { to: h.to, spokenLang: h.spokenLang, audio: !!h.audioPath, bytesToCloud: 0 });
  } catch (err) {
    console.warn(`\n handout (translate/TTS) unavailable: ${String(err?.message ?? err).slice(0, 90)}`);
    console.warn("  (the Bergamot pair + Supertonic must be cached on this device, npm run pull-models)");
  }
}

await shutdown();
process.exit(0);
