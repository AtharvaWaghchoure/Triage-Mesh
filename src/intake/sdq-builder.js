import { ageToBand, normalizeSex } from "./sdq-schema.js";

const SYMPTOM_LEXICON = [
  "chest pain", "shortness of breath", "breathlessness", "difficulty breathing", "sweating",
  "diaphoresis", "palpitations", "dizziness", "syncope", "fainting", "fever", "chills", "cough",
  "wheeze", "wheezing", "severe headache", "headache", "neck stiffness", "photophobia", "confusion",
  "nausea", "vomiting", "diarrhoea", "diarrhea", "watery diarrhoea", "abdominal pain", "back pain",
  "rash", "bleeding", "seizure", "weakness", "numbness", "fatigue", "thirst", "poor feeding",
  "unable to speak full sentences", "unable to speak in full sentences", "sore throat", "dysuria",
  "blurred vision", "slurred speech", "jaundice", "swelling",
];
const MED_LEXICON = [
  "warfarin", "aspirin", "ibuprofen", "naproxen", "diclofenac", "paracetamol", "acetaminophen",
  "salbutamol", "albuterol", "metformin", "insulin", "lisinopril", "enalapril", "amlodipine",
  "atorvastatin", "simvastatin", "clarithromycin", "erythromycin", "amoxicillin", "ciprofloxacin",
  "prednisolone", "prednisone", "spironolactone", "furosemide", "omeprazole", "fluoxetine",
  "sertraline", "phenelzine", "heparin", "clopidogrel", "digoxin", "morphine", "codeine", "tramadol",
  "gabapentin", "levothyroxine", "ramipril", "bisoprolol", "metoprolol",
];
const HISTORY_TERMS = {
  hypertension: "hypertension", htn: "hypertension", "high blood pressure": "hypertension",
  diabetes: "diabetes", "type 2 diabetes": "diabetes",
  copd: "COPD", asthma: "asthma", ckd: "chronic kidney disease", "kidney impairment": "kidney impairment",
  "heart failure": "heart failure", cad: "coronary artery disease",
  "coronary artery disease": "coronary artery disease", "atrial fibrillation": "atrial fibrillation",
  af: "atrial fibrillation", epilepsy: "epilepsy", stroke: "stroke", "peptic ulcer": "peptic ulcer",
  pregnancy: "pregnancy", pregnant: "pregnancy", cancer: "cancer", tuberculosis: "tuberculosis",
  tb: "tuberculosis", hypothyroidism: "hypothyroidism", depression: "depression",
};

const dedupe = (a) => [...new Set(a)];
function matchLexicon(lower, lexicon) {
  return dedupe(lexicon.filter((t) => lower.includes(t)));
}
function dropSubsumed(terms) {
  return terms.filter((t) => !terms.some((o) => o !== t && o.includes(t)));
}

function extractAgeSex(text) {
  let age, sex;
  const yo = text.match(/\b(\d{1,3})\s*(?:-\s*)?(?:yo|y\/o|y\.o\.|years?[-\s]*old|year[-\s]*old)\b/i);
  const ageKw = text.match(/\bage[:\s]+(\d{1,3})\b/i);
  const compact = text.match(/\b(\d{1,3})\s*([MF])\b/);
  if (yo) age = yo[1];
  else if (ageKw) age = ageKw[1];
  else if (compact) { age = compact[1]; sex = compact[2]; }

  if (!sex) {
    const sm = text.match(/\b(male|female|man|woman|boy|girl|gentleman|lady)\b/i);
    if (sm) sex = sm[1];
  }
  if (age == null) {
    if (/\b(newborn|neonate)\b/i.test(text)) age = "0";
    const wk = text.match(/\b(\d{1,2})\s*weeks?\s*old\b/i);
    const mo = text.match(/\b(\d{1,2})\s*months?\s*old\b/i);
    if (wk) age = "0";
    else if (mo) age = String(Number(mo[1]) >= 12 ? 1 : 0);
  }
  return { age_band: ageToBand(age), sex: normalizeSex(sex) };
}

function extractVitals(text) {
  const v = {};
  const hr = text.match(/\b(?:hr|heart rate|pulse)[:\s]*~?(\d{2,3})\b/i);
  const bp = text.match(/\b(?:bp|blood pressure)[:\s]*(\d{2,3}\/\d{2,3})\b/i) || text.match(/\b(\d{2,3}\/\d{2,3})\s*mmhg\b/i);
  const bpOver = text.match(/\b(\d{2,3})\s*over\s*(\d{2,3})\b/i);
  const spo2 = text.match(/\b(?:spo2|o2\s*sat\w*|oxygen saturation|sats?)[:\s]*~?(\d{2,3})\s*%?/i);
  const rr = text.match(/\b(?:rr|resp(?:iratory)?\s*rate|resps?)[:\s]*~?(\d{1,2})\b/i);
  const temp = text.match(/\b(?:temp(?:erature)?)[:\s]*~?(\d{2,3}(?:\.\d)?)\s*°?\s*[cf]?\b/i);
  if (hr) v.hr = Number(hr[1]);
  if (bp) v.bp = bp[1];
  else if (bpOver) v.bp = `${bpOver[1]}/${bpOver[2]}`;
  if (spo2) v.spo2 = Number(spo2[1]);
  if (rr) v.rr = Number(rr[1]);
  if (temp) { const t = Number(temp[1]); if (t > 30 && t < 110) v.temp = t; }
  return v;
}

function extractHistory(lower) {
  const fromLex = dedupe(Object.keys(HISTORY_TERMS).filter((k) => new RegExp(`\\b${k}\\b`).test(lower)).map((k) => HISTORY_TERMS[k]));
  const m = lower.match(/\b(?:hx|h\/o|pmh|past medical history|history of)\b[:\s]+([^.;\n]+)/i);
  let extra = [];
  if (m) extra = m[1]
    .split(/[,/]| and |\s{2,}/)
    .map((s) => s.replace(/\b(nkda|no known(?: drug)? allergies|none|nil)\b.*$/i, "").trim())
    .filter((s) => s && s.length < 40);
  return dedupe([...fromLex, ...extra]);
}

function extractAllergies(text) {
  if (/\bnkda\b|no known (?:drug )?allergies/i.test(text)) return [];
  const m = text.match(/\ballerg(?:ic to|ies?|y)[:\s]+([^.;\n]+)/i);
  if (!m) return [];
  return m[1].split(/[,/]| and /).map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 5);
}

function extractChiefComplaint(text, symptoms) {
  const cc = text.match(/\b(?:c\/o|complain(?:s|ing)? of|presents? with|presenting with|chief complaint|cc|reports?)\b[:\s]+([^.;\n]+)/i);
  if (cc) {
    const phrase = cc[1].replace(/\s+(?:for|since|over|x)\s+\d.*$/i, "").split(/[,.;]/)[0].trim();
    if (phrase) return phrase.toLowerCase();
  }
  return symptoms[0];
}

export function buildSDQ(rawText, hints = {}) {
  const text = String(rawText).replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();
  const lower = text.toLowerCase();

  const { age_band, sex } = extractAgeSex(text);
  const vitals = extractVitals(text);
  const symptoms = dropSubsumed(matchLexicon(lower, SYMPTOM_LEXICON));
  const meds = matchLexicon(lower, MED_LEXICON);
  const history = extractHistory(lower);
  const allergies = extractAllergies(text);
  const chief_complaint = extractChiefComplaint(text, symptoms) || hints.chief_complaint;

  const sdq = {};
  if (age_band) sdq.age_band = age_band;
  if (sex) sdq.sex = sex;
  if (chief_complaint) sdq.chief_complaint = chief_complaint;
  if (symptoms.length) sdq.symptoms = symptoms;
  if (Object.keys(vitals).length) sdq.vitals = vitals;
  if (meds.length) sdq.meds = meds;
  if (history.length) sdq.history = history;
  if (allergies.length) sdq.allergies = allergies;

  return {
    sdq,
    trace: { age_band, sex, vitals, symptoms, meds, history, allergies, chief_complaint, chars: text.length },
  };
}
