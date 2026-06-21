import { GOLD } from "../src/eval/cases.js";
import { scoreCase, aggregate, table } from "../src/eval/score.js";
import { selectGuidelines } from "../src/consumer/grounding.js";

if (process.argv.includes("--selftest")) {
  let fails = 0;
  const ok = (c, m) => { if (!c) { fails++; console.log(`    ${m}`); } else console.log(`    ${m}`); };
  const good = {
    acuity: "emergency", escalate_to_human: true,
    red_flags: ["Chest pain with cardiac features, consider acute coronary syndrome."],
    drug_interactions: [{ pair: "warfarin + aspirin", note: "Increased bleeding risk." }],
    differentials: [{ condition: "acute coronary syndrome", why: "classic features" }],
    patient_handout: "x", summary: "x",
  };
  const bad = { acuity: "self_care", escalate_to_human: false, red_flags: [], drug_interactions: [], differentials: [], patient_handout: "x" };
  const sg = scoreCase(good, GOLD[0]);
  const sb = scoreCase(bad, GOLD[0]);
  ok(sg.safety_ok && sg.redflag.frac === 1 && sg.interaction.frac === 1 && sg.differential.frac === 1, "good chest-pain triage scores SAFE + full recall");
  ok(!sb.safety_ok && !sb.acuity_ok && sb.redflag.frac === 0, "missed-emergency triage scores UNSAFE (acuity + red flags fail)");
  const overEsc = scoreCase({ acuity: "emergency", escalate_to_human: true, red_flags: [], drug_interactions: [], differentials: [], patient_handout: "x" }, GOLD[4]);
  ok(!overEsc.acuity_ok, "over-escalated diarrhoea (emergency) fails the maxAcuity control");
  console.log(fails === 0 ? "\n scorer self-test passed" : `\n ${fails} failure(s)`);
  process.exit(fails === 0 ? 0 : 1);
}

const { prepareIdentity } = await import("../src/identity/launch.js");
prepareIdentity("eval");
const { loadModel, unloadModel, shutdown } = await import("../src/sdk/qvac.js");
const { MODELS, llmModelType } = await import("../src/models.js");
const { triage } = await import("../src/hub/reason.js");

const modelSrc = process.env.MODEL_SRC || process.env.QVAC_MEDPSY_SRC || MODELS[process.env.MODEL || "tiny"];
const label = process.env.MODEL_LABEL
  || (process.env.MODEL_SRC ? "model" : process.env.QVAC_MEDPSY_SRC ? "MedPsy" : (process.env.MODEL || "tiny"));

console.log(`Eval, model: ${label} · ${GOLD.length} gold cases x {base, +RAG}\n`);
let lastPct = -1;
let modelId;
try {
  modelId = await loadModel({
    modelSrc, modelConfig: { ctx_size: 4096 }, ...llmModelType(modelSrc),
    onProgress: (p) => { const pct = Math.floor(p?.percentage ?? 0); if (pct !== lastPct) { lastPct = pct; process.stderr.write(`\r  load ${pct}%   `); } },
  });

  async function runCondition(useRag) {
    const scores = []; let tok = 0, ms = 0;
    for (const g of GOLD) {
      const references = useRag ? selectGuidelines(g.sdq, 3) : [];
      let n = 0; const t0 = performance.now();
      try {
        const result = await triage({ modelId, sdq: g.sdq, references, onToken: () => n++ });
        scores.push(scoreCase(result, g));
      } catch (err) {
        process.stderr.write(`\n  [${g.name}] failed: ${String(err?.message ?? err).slice(0, 60)}\n`);
        scores.push(scoreCase({ acuity: "self_care", escalate_to_human: false, red_flags: [], drug_interactions: [], differentials: [], patient_handout: "" }, g));
      }
      ms += performance.now() - t0; tok += n;
    }
    return { agg: aggregate(scores), tok: tok / GOLD.length, ms: ms / GOLD.length, scores };
  }

  const base = await runCondition(false);
  const rag = await runCondition(true);

  console.log("\n\n=== EVAL TABLE (higher is better; safety should be 100%) ===");
  console.log(table([{ label: `${label} base`, ...base }, { label: `${label} +RAG`, ...rag }]));
  console.log("\nper-case safety floor (+RAG):");
  rag.scores.forEach((s) => console.log(`  ${s.safety_ok ? "" : ""} ${s.name.padEnd(11)} acuity=${s.acuity} redflag=${s.redflag.hit}/${s.redflag.total} interact=${s.interaction.hit}/${s.interaction.total} diff=${s.differential.hit}/${s.differential.total}`));
  console.log(`\ndelta differential recall (RAG - base): ${rag.agg.differential_recall - base.agg.differential_recall} pts` +
    `  ${label === "tiny" ? "(tiny stand-in, MedPsy/MedGemma fill the real reasoning numbers; guardrails hold the safety floor for any model)" : ""}`);
} catch (e) {
  const msg = String(e?.message ?? e);
  if (/MODEL_LOAD_FAILED|REQUEST_TIMEOUT|timed out/i.test(msg)) {
    console.log(`\n  model unavailable in this environment (${msg.split(":")[0]}), run --selftest for the scorer, or pre-pull the model.`);
    process.exit(0);
  }
  console.error("eval error:", e?.stack ?? e); process.exitCode = 1;
} finally {
  if (modelId) await unloadModel({ modelId }).catch(() => {});
  await shutdown();
}
