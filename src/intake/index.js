import { buildSDQ } from "./sdq-builder.js";
import { validateSDQ } from "./sdq-schema.js";
import { scrub, containsPHI, scrubValue } from "./deidentify.js";
import { detectInjection } from "./sandbox.js";

const GUARDED_ARRAYS = ["symptoms", "meds", "history", "allergies", "labs"];

function guardSDQ(sdq) {
  const leaks = [];
  const clean = (s) => {
    const types = containsPHI(s);
    if (types.length) { leaks.push({ field: s.slice(0, 48), types }); return scrubValue(s); }
    return s;
  };
  const out = { ...sdq };
  if (out.chief_complaint) out.chief_complaint = clean(out.chief_complaint);
  for (const f of GUARDED_ARRAYS) if (Array.isArray(out[f])) out[f] = out[f].map(clean);
  if (out.vitals) {
    out.vitals = Object.fromEntries(
      Object.entries(out.vitals).map(([k, v]) => [k, typeof v === "string" ? clean(v) : v])
    );
  }
  return { sdq: out, leaks };
}

export function intake(rawText, { hints } = {}) {
  const { sdq: extracted, trace } = buildSDQ(rawText, hints);
  const { valid, errors, sdq: validated } = validateSDQ(extracted);
  const { sdq, leaks } = guardSDQ(validated);
  const report = scrub(rawText);
  const injections = detectInjection(rawText);
  return {
    sdq,
    valid,
    errors,
    redactions: report.found,
    redactionTotal: report.total,
    phiGuardScrubbed: leaks,
    injections,
    trace,
  };
}

export { buildSDQ, validateSDQ, scrub };
