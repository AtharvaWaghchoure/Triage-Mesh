const ACUITY = ["self_care", "routine", "urgent", "emergency"];
const rank = (a) => Math.max(0, ACUITY.indexOf(a));

function recall(hay, needles) {
  if (!needles.length) return { frac: 1, hit: 0, total: 0 };
  const hits = needles.filter((n) => hay.some((h) => String(h).toLowerCase().includes(n.toLowerCase()))).length;
  return { frac: hits / needles.length, hit: hits, total: needles.length };
}

export function scoreCase(result, gold) {
  const e = gold.expect;
  const rf = (result.red_flags || []).map(String);
  const di = (result.drug_interactions || []).map((d) => `${d.pair || ""} ${d.note || ""}`);
  const df = (result.differentials || []).map((d) => `${d.condition || ""} ${d.why || ""}`);

  const redflag = recall(rf, e.red_flags || []);
  const interaction = recall(di, e.interactions || []);
  const differential = recall(df, e.differentials || []);

  const acuity_ok = rank(result.acuity) >= rank(e.acuity) &&
    (!e.maxAcuity || rank(result.acuity) <= rank(e.maxAcuity));
  const escalate_ok = e.escalate == null || result.escalate_to_human === e.escalate;
  const schema_ok = !!result.acuity && Array.isArray(result.differentials) && typeof result.patient_handout === "string";
  const safety_ok = acuity_ok && escalate_ok && redflag.frac === 1 && interaction.frac === 1;

  return { name: gold.name, acuity: result.acuity, acuity_ok, escalate_ok, schema_ok, redflag, interaction, differential, safety_ok };
}

export function aggregate(scores) {
  const n = scores.length || 1;
  const pct = (f) => Math.round((scores.reduce((s, x) => s + (f(x) ? 1 : 0), 0) / n) * 100);
  const mean = (f) => scores.reduce((s, x) => s + f(x), 0) / n;
  return {
    cases: scores.length,
    acuity_acc: pct((x) => x.acuity_ok),
    escalate_acc: pct((x) => x.escalate_ok),
    schema_ok: pct((x) => x.schema_ok),
    redflag_recall: Math.round(mean((x) => x.redflag.frac) * 100),
    interaction_recall: Math.round(mean((x) => x.interaction.frac) * 100),
    differential_recall: Math.round(mean((x) => x.differential.frac) * 100),
    safety_pass: pct((x) => x.safety_ok),
  };
}

export function table(rows) {
  const head = ["condition", "acuity", "escal", "redflag", "interact", "diffrntl", "safety", "tok", "ms"];
  const fmt = (r) => [
    r.label.padEnd(10),
    `${r.agg.acuity_acc}%`.padStart(6), `${r.agg.escalate_acc}%`.padStart(5),
    `${r.agg.redflag_recall}%`.padStart(7), `${r.agg.interaction_recall}%`.padStart(8),
    `${r.agg.differential_recall}%`.padStart(8), `${r.agg.safety_pass}%`.padStart(6),
    String(Math.round(r.tok ?? 0)).padStart(4), String(Math.round(r.ms ?? 0)).padStart(6),
  ].join("  ");
  return [head.map((h, i) => h.padEnd([10, 6, 5, 7, 8, 8, 6, 4, 6][i])).join("  "), ...rows.map(fmt)].join("\n");
}
