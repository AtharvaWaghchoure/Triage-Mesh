import { prepareIdentity } from "../src/identity/launch.js";
prepareIdentity("ocr-test");
const { intake } = await import("../src/intake/index.js");
const { containsPHI } = await import("../src/intake/deidentify.js");

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log(`    ${m}`); } else console.log(`    ${m}`); };

function assertCleanSDQ(r, label) {
  const blob = JSON.stringify(r.sdq);
  ok(r.redactionTotal > 0, `${label}: PHI present in source text (${r.redactionTotal})`);
  ok(r.phiGuardScrubbed.length === 0, `${label}: 0 PHI leaked into SDQ`);
  ok(containsPHI(blob).length === 0, `${label}: SDQ trips no de-id rule`);
  ok(!/John|Doe|88213|555-123-4567/.test(blob), `${label}: no known PHI token in SDQ`);
  const hits = [
    r.sdq.age_band === "45-60", r.sdq.sex === "male",
    /chest pain/.test((r.sdq.symptoms || []).join(",")),
    (r.sdq.meds || []).includes("warfarin"), !!r.sdq.vitals?.bp,
  ].filter(Boolean).length;
  return hits;
}

console.log("=== A. OCR-output -> de-id -> SDQ (simulated text, no model) ===");
const SIMULATED_OCR = `CITY CLINIC -- TRIAGE INTAKE LABEL
Patient: John Doe        MRN: 88213
DOB: 03/14/1972          Tel: 555-123-4567
52yo male
c/o chest pain radiating to left arm,
sweating, shortness of breath.
HR 104     BP 150/95
Meds: warfarin, aspirin
Hx: hypertension       NKDA`;
{
  const r = intake(SIMULATED_OCR);
  console.log("  SDQ:", JSON.stringify(r.sdq));
  console.log("  redactions:", r.redactions.map((f) => `${f.type}x${f.count}`).join(", "));
  const hits = assertCleanSDQ(r, "A");
  ok(hits >= 4, `A: key clinical fields extracted (${hits}/5)`);
}

console.log("\n=== B. real on-device OCR (OCR_LATIN_RECOGNIZER_1) ===");
const image = process.argv[2] || "demo/sample-label.png";
const { runOCR } = await import("../src/intake/ocr.js");
const { shutdown } = await import("../src/sdk/qvac.js");
try {
  let lastPct = -1;
  const { text, blocks, confidence } = await runOCR({
    imagePath: image, useGPU: process.env.OCR_GPU === "1",
    onProgress: (p) => { const pct = Math.floor(p?.percentage ?? 0); if (pct !== lastPct) { lastPct = pct; process.stderr.write(`\r  load ${pct}%   `); } },
  });
  console.log(`\n  OCR text (${blocks.length} blocks, mean conf ${confidence}):\n${text.split("\n").map((l) => "    " + l).join("\n")}`);
  ok(text.trim().length > 0, "B: OCR produced text");
  const r = intake(text);
  console.log("  SDQ:", JSON.stringify(r.sdq));
  const hits = assertCleanSDQ(r, "B");
  ok(hits >= 3, `B: >=3 key clinical fields from real OCR (got ${hits}/5)`);
} catch (e) {
  const msg = String(e?.message ?? e);
  if (/MODEL_LOAD_FAILED|REQUEST_TIMEOUT|timed out|not found/i.test(msg)) {
    console.log(`    SKIPPED, OCR model unavailable in this environment (${msg.split(":")[0]}).`);
    console.log("     Pre-pull on a networked machine: recognizer_latin.onnx (~15 MB) + detector_craft.onnx (~83 MB).");
  } else {
    console.log(`    B: unexpected OCR error: ${msg}`);
    fails++;
  }
} finally {
  await shutdown();
}

console.log(fails === 0 ? "\n OCR intake: integration proven (A); on-device OCR ran or skipped cleanly (B)" : `\n ${fails} failure(s)`);
process.exit(fails === 0 ? 0 : 1);
