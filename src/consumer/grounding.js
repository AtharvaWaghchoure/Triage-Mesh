// Consumer-side grounding over the public guideline corpus via IDF token overlap (no embed model).
// ragSearch does NOT cross the delegate boundary, so the thin consumer cannot ask the Hub to retrieve;
// it grounds locally over non-PHI public text and delegates only the completion.
import { CLINIC_GUIDELINES } from "../hub/guidelines.js";

const STOP = new Set(
  "a an and are as at be by for from has have in is it its of on or that the to with within without patient history current signs symptom symptoms"
    .split(" ")
);
const tokenize = (s) =>
  (String(s).toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 2 && !STOP.has(w));

function buildIndex(docs) {
  const df = new Map();
  const docTokens = docs.map((d) => {
    const toks = tokenize(d);
    for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
    return toks;
  });
  return { df, docTokens, N: docs.length };
}
const INDEX = buildIndex(CLINIC_GUIDELINES);

export function sdqQueryTerms(sdq = {}) {
  return [
    sdq.chief_complaint,
    ...(sdq.symptoms || []),
    ...(sdq.meds || []),
    ...(sdq.history || []),
    ...(sdq.labs || []),
  ]
    .filter(Boolean)
    .join(" ");
}

export function selectGuidelines(sdq, k = 3) {
  const q = new Set(tokenize(sdqQueryTerms(sdq)));
  const { df, docTokens, N } = INDEX;
  return CLINIC_GUIDELINES.map((text, i) => {
    const tf = new Map();
    for (const t of docTokens[i]) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const t of q) {
      if (!tf.has(t)) continue;
      const idf = Math.log(1 + N / (df.get(t) || 1));
      score += idf * (tf.get(t) / (tf.get(t) + 1));
    }
    return { text, score: Number(score.toFixed(4)) };
  })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
