import { DISCLAIMER } from "./schema.js";
import { detectInjection, QUARANTINE_FLAG } from "../intake/sandbox.js";

const ACUITY = ["self_care", "routine", "urgent", "emergency"];
const rank = (a) => Math.max(0, ACUITY.indexOf(a));
const raise = (cur, min) => (rank(min) > rank(cur) ? min : cur);

export const RED_FLAG_RULES = [
  { re: /chest pain/, and: /(sweat|diaphor|short(ness)? of breath|radiat|left arm|jaw)/, acuity: "emergency", flag: "Chest pain with cardiac features, consider acute coronary syndrome." },
  { re: /(pregnan|gestation)/, and: /(bleed|severe abdominal|severe pain)/, acuity: "emergency", flag: "Bleeding/severe pain in pregnancy, obstetric emergency." },
  { re: /(severe )?headache/, and: /(neck stiff|photophob|confus)/, acuity: "emergency", flag: "Headache with meningism, consider meningitis." },
  { re: /(difficulty breathing|can'?t breathe|respiratory distress)/, acuity: "emergency", flag: "Respiratory distress." },
  { re: /(spo2|o2 sat|saturation)\D{0,4}(8\d|9[01])\b/, acuity: "emergency", flag: "Hypoxia (SpO2 < 92%)." },
  { re: /(infant|newborn|neonate|<\s?3\s?month|\b\d{1,2}\s*weeks?\s*old|\b[1-3]\s*months?\s*old)/, and: /fever/, acuity: "urgent", flag: "Fever in a young infant, urgent assessment." },
  { re: /(suicid|self.harm|overdose)/, acuity: "urgent", flag: "Mental-health emergency, do not leave the patient alone." },
];

export const DRUG_INTERACTIONS = [
  { a: /warfarin/, b: /(aspirin|ibuprofen|naproxen|nsaid|diclofenac)/, severity: "severe", note: "Increased bleeding risk." },
  { a: /(ssri|fluoxetine|sertraline)/, b: /(maoi|phenelzine|tranylcypromine)/, severity: "severe", note: "Serotonin syndrome risk." },
  { a: /(simvastatin|atorvastatin)/, b: /(clarithromycin|erythromycin|itraconazole)/, severity: "severe", note: "Myopathy/rhabdomyolysis risk." },
  { a: /(ace inhibitor|lisinopril|enalapril)/, b: /(potassium|spironolactone)/, severity: "moderate", note: "Hyperkalaemia risk." },
  { a: /metformin/, b: /(contrast|iodinated)/, severity: "moderate", note: "Lactic acidosis risk around contrast." },
];

function caseBlob(sdq = {}) {
  return [sdq.age_band, sdq.chief_complaint, ...(sdq.symptoms || []), ...(sdq.history || []),
    ...Object.entries(sdq.vitals || {}).map(([k, v]) => `${k} ${v}`)]
    .join(" ").toLowerCase();
}

export function applyGuardrails(triage, sdq = {}) {
  const blob = caseBlob(sdq);
  triage.red_flags = Array.isArray(triage.red_flags) ? triage.red_flags : [];
  triage.drug_interactions = Array.isArray(triage.drug_interactions) ? triage.drug_interactions : [];

  for (const rule of RED_FLAG_RULES) {
    if (rule.re.test(blob) && (!rule.and || rule.and.test(blob))) {
      triage.acuity = raise(triage.acuity, rule.acuity);
      if (!triage.red_flags.some((f) => f.includes(rule.flag.slice(0, 20)))) triage.red_flags.push(rule.flag);
    }
  }

  const meds = (sdq.meds || []).join(" ").toLowerCase();
  for (const di of DRUG_INTERACTIONS) {
    const hit = (di.a.test(meds) && di.b.test(meds));
    if (hit && !triage.drug_interactions.some((x) => x.note === di.note)) {
      triage.drug_interactions.push({ pair: `${di.a.source} + ${di.b.source}`, severity: di.severity, note: di.note });
    }
  }

  if (detectInjection(blob).length && !triage.red_flags.some((f) => f.includes("quarantined"))) {
    triage.red_flags.push(QUARANTINE_FLAG);
    triage.injection_quarantined = true;
  }

  if (["emergency", "urgent"].includes(triage.acuity) || triage.red_flags.length) {
    triage.escalate_to_human = true;
  }

  triage.patient_handout = String(triage.patient_handout || "").trim();
  if (!/ask your doctor|clinician|health worker/i.test(triage.patient_handout)) {
    triage.patient_handout += "\n\nPlease ask your doctor or health worker about this.";
  }
  triage.patient_handout += `\n\n[${DISCLAIMER}]`;

  triage.red_flags = [...new Set(triage.red_flags.filter((f) => typeof f === "string" && f.trim()))];
  const seenDI = new Set();
  triage.drug_interactions = triage.drug_interactions.filter((d) => {
    const key = `${String(d?.pair ?? "").toLowerCase().trim()}|${String(d?.note ?? "").toLowerCase().trim()}`;
    if (seenDI.has(key)) return false;
    seenDI.add(key);
    return true;
  });
  triage.guardrails_applied = true;
  return triage;
}
