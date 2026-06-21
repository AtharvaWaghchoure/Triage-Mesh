
export const AGE_BANDS = ["0-1", "1-5", "5-12", "12-18", "18-30", "30-45", "45-60", "60-75", "75-90", "90+"];
export const SEXES = ["male", "female", "other", "unknown"];

export function ageToBand(age) {
  const a = Number(age);
  if (!Number.isFinite(a) || a < 0) return undefined;
  if (a >= 90) return "90+";
  const edges = [1, 5, 12, 18, 30, 45, 60, 75, 90];
  for (let i = 0; i < edges.length; i++) if (a < edges[i]) return AGE_BANDS[i];
  return "90+";
}

export function normalizeSex(s) {
  const t = String(s || "").trim().toLowerCase();
  if (/^(m|male|man|boy|gentleman)$/.test(t)) return "male";
  if (/^(f|female|woman|girl|lady)$/.test(t)) return "female";
  if (!t) return undefined;
  return SEXES.includes(t) ? t : "unknown";
}

const STRING_ARRAY_FIELDS = ["symptoms", "labs", "meds", "allergies", "history"];

export function validateSDQ(input = {}) {
  const errors = [];
  const sdq = {};

  if (input.age_band != null) {
    if (AGE_BANDS.includes(input.age_band)) sdq.age_band = input.age_band;
    else errors.push(`age_band "${input.age_band}" not in ${AGE_BANDS.join("|")}`);
  }
  if (input.sex != null) {
    const s = normalizeSex(input.sex);
    if (s) sdq.sex = s;
  }
  if (input.chief_complaint != null) sdq.chief_complaint = String(input.chief_complaint).trim();

  for (const f of STRING_ARRAY_FIELDS) {
    if (input[f] == null) continue;
    const arr = (Array.isArray(input[f]) ? input[f] : [input[f]])
      .map((x) => String(x).trim()).filter(Boolean);
    if (arr.length) sdq[f] = [...new Set(arr)];
  }

  if (input.vitals && typeof input.vitals === "object") {
    const v = {};
    for (const [k, val] of Object.entries(input.vitals)) {
      if (val == null || val === "") continue;
      v[k] = val;
    }
    if (Object.keys(v).length) sdq.vitals = v;
  }

  if (!sdq.chief_complaint && !(sdq.symptoms?.length)) {
    errors.push("SDQ has neither a chief_complaint nor any symptoms");
  }
  return { valid: errors.length === 0, errors, sdq };
}
