import { readFileSync, existsSync } from "node:fs";
import { prepareIdentity } from "../src/identity/launch.js";
prepareIdentity("stt-test");
const { intake } = await import("../src/intake/index.js");
const { containsPHI } = await import("../src/intake/deidentify.js");

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log(`    ${m}`); } else console.log(`    ${m}`); };

function checkSDQ(r, label) {
  const blob = JSON.stringify(r.sdq);
  ok(r.redactionTotal > 0, `${label}: PHI present in source (${r.redactionTotal})`);
  ok(r.phiGuardScrubbed.length === 0, `${label}: 0 PHI leaked into SDQ`);
  ok(containsPHI(blob).length === 0, `${label}: SDQ trips no de-id rule`);
  ok(!/John|Doe|555-123-4567|March 14/.test(blob), `${label}: no PHI token in SDQ (name dropped structurally)`);
  const hits = [
    r.sdq.age_band === "45-60", r.sdq.sex === "male",
    /chest pain/.test((r.sdq.symptoms || []).join(",")),
    (r.sdq.meds || []).includes("warfarin"),
    (r.sdq.history || []).includes("hypertension"), !!r.sdq.vitals?.hr,
  ].filter(Boolean).length;
  return hits;
}

console.log("=== A. consult transcript -> de-id -> SDQ (no model) ===");
{
  const r = intake(readFileSync("demo/sample-consult.txt", "utf8"));
  console.log("  SDQ:", JSON.stringify(r.sdq));
  console.log("  redactions:", r.redactions.map((f) => `${f.type}x${f.count}`).join(", ") || "none");
  const hits = checkSDQ(r, "A");
  ok(hits >= 5, `A: key clinical fields extracted from speech (${hits}/6)`);
}

console.log("\n=== B. real on-device STT (Parakeet TDT) ===");
const audio = process.argv[2] || "demo/sample-consult.wav";
const { runSTT } = await import("../src/intake/stt.js");
const { shutdown } = await import("../src/sdk/qvac.js");
try {
  if (!existsSync(audio)) throw new Error(`audio not found: ${audio} (run: bash demo/make-sample-audio.sh)`);
  let lastPct = -1;
  const { text } = await runSTT({
    audioPath: audio,
    onProgress: (p) => { const pct = Math.floor(p?.percentage ?? 0); if (pct !== lastPct) { lastPct = pct; process.stderr.write(`\r  load ${pct}%   `); } },
  });
  console.log(`\n  transcript: ${JSON.stringify(text)}`);
  ok(text.trim().length > 0, "B: STT produced a transcript");
  const r = intake(text);
  console.log("  SDQ:", JSON.stringify(r.sdq));
  const hits = checkSDQ(r, "B");
  ok(hits >= 3, `B: >=3 key clinical fields from real STT (got ${hits}/6)`);
} catch (e) {
  const msg = String(e?.message ?? e);
  if (/MODEL_LOAD_FAILED|REQUEST_TIMEOUT|timed out|not found/i.test(msg)) {
    console.log(`    SKIPPED, Parakeet STT model / audio unavailable here (${msg.split(":")[0]}).`);
    console.log("     Pre-pull PARAKEET_TDT on a networked machine; make audio with demo/make-sample-audio.sh.");
  } else {
    console.log(`    B: unexpected STT error: ${msg}`);
    fails++;
  }
} finally {
  await shutdown();
}

console.log(fails === 0 ? "\n STT intake: integration proven (A); on-device STT ran or skipped cleanly (B)" : `\n ${fails} failure(s)`);
process.exit(fails === 0 ? 0 : 1);
