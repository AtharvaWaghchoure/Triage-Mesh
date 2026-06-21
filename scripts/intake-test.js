import { intake } from "../src/intake/index.js";
import { containsPHI } from "../src/intake/deidentify.js";
import { INTAKE_NOTES, KNOWN_PHI_TOKENS } from "../src/intake/samples.js";

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.log(`    ${msg}`); } else console.log(`    ${msg}`); };

const EXPECT = {
  "chest-pain": (s) => {
    ok(s.age_band === "45-60", `age_band 45-60 (got ${s.age_band})`);
    ok(s.sex === "male", `sex male (got ${s.sex})`);
    ok(/chest pain/.test((s.symptoms || []).join(",")), "symptom: chest pain");
    ok((s.meds || []).includes("warfarin") && (s.meds || []).includes("aspirin"), "meds: warfarin + aspirin");
    ok(s.vitals?.hr === 104 && s.vitals?.bp === "150/95", `vitals hr=104 bp=150/95 (got ${JSON.stringify(s.vitals)})`);
    ok((s.history || []).includes("hypertension"), "history: hypertension");
  },
  "peds-fever": (s) => {
    ok(s.age_band === "0-1", `age_band 0-1 (got ${s.age_band})`);
    ok(s.sex === "female", `sex female (got ${s.sex})`);
    ok((s.symptoms || []).includes("fever"), "symptom: fever");
    ok(s.vitals?.temp === 38.7 && s.vitals?.hr === 160, `vitals temp=38.7 hr=160 (got ${JSON.stringify(s.vitals)})`);
  },
  "asthma": (s) => {
    ok(s.age_band === "18-30", `age_band 18-30 (got ${s.age_band})`);
    ok(s.sex === "female", `sex female (got ${s.sex})`);
    ok(s.vitals?.spo2 === 90 && s.vitals?.rr === 28, `vitals spo2=90 rr=28 (got ${JSON.stringify(s.vitals)})`);
    ok((s.meds || []).includes("salbutamol"), "meds: salbutamol");
    ok((s.history || []).includes("asthma"), "history: asthma");
  },
};

for (const [name, note] of Object.entries(INTAKE_NOTES)) {
  console.log(`\n=== ${name} ===`);
  const r = intake(note);
  console.log("  SDQ:", JSON.stringify(r.sdq));
  console.log("  redactions in note:", r.redactions.map((f) => `${f.type}x${f.count}`).join(", ") || "none");

  ok(r.redactionTotal > 0, `PHI present in the raw note (${r.redactionTotal} identifier(s))`);
  ok(r.phiGuardScrubbed.length === 0, `nothing leaked into an SDQ field (guard scrubbed ${r.phiGuardScrubbed.length})`);
  const blob = JSON.stringify(r.sdq);
  ok(containsPHI(blob).length === 0, `SDQ trips no de-id rule (${containsPHI(blob).join(",") || "clean"})`);
  const leakedTokens = KNOWN_PHI_TOKENS.filter((t) => blob.includes(t));
  ok(leakedTokens.length === 0, `no known PHI token in SDQ${leakedTokens.length ? ", LEAKED: " + leakedTokens.join(", ") : ""}`);
  ok(r.valid, `SDQ validates${r.errors.length ? ", " + r.errors.join("; ") : ""}`);

  EXPECT[name]?.(r.sdq);
}

console.log(failures === 0 ? "\n intake: PHI stripped, SDQ extracted + validated for all notes" : `\n intake: ${failures} assertion(s) failed`);
process.exit(failures === 0 ? 0 : 1);
