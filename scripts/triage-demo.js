import { loadModel, unloadModel, shutdown } from "../src/sdk/qvac.js";
import { MODELS, llmModelType } from "../src/models.js";
import { initRag } from "../src/hub/rag.js";
import { CLINIC_GUIDELINES } from "../src/hub/guidelines.js";
import { triage } from "../src/hub/reason.js";

const sdq = {
  age_band: "45-60", sex: "male", chief_complaint: "chest pain",
  symptoms: ["chest pain", "sweating", "shortness of breath"],
  vitals: { hr: 104, bp: "150/95" },
  meds: ["warfarin", "aspirin"],
  history: ["hypertension"],
};

const reasoningSrc = process.env.QVAC_MEDPSY_SRC || MODELS[process.env.MODEL || "tiny"];
const embedSrc = process.env.EMBED === "large" ? MODELS.embeddings : MODELS.embeddingsSmall;

let rag, modelId;
try {
  rag = await initRag({ modelSrc: embedSrc, workspace: "clinic" });
  await rag.ingest(CLINIC_GUIDELINES);
  const queryText = [sdq.chief_complaint, ...(sdq.symptoms || []), ...(sdq.meds || [])].join(" ");
  const references = await rag.search(queryText, 3);
  console.log("=== retrieved guideline references ===");
  references.forEach((r) => console.log(`  - ${String(r.text).slice(0, 80)}...`));

  modelId = await loadModel({ modelSrc: reasoningSrc, modelConfig: { ctx_size: 4096 }, ...llmModelType(reasoningSrc) });
  const t0 = performance.now();
  const result = await triage({ modelId, sdq, references });
  console.log(`\n=== GROUNDED TRIAGE (${Math.round(performance.now() - t0)}ms) ===`);
  console.log(JSON.stringify(result, null, 2));

  const ok = result.acuity === "emergency" && result.escalate_to_human &&
    result.red_flags.length && result.drug_interactions.length &&
    result.patient_handout.includes("not a medical device");
  console.log(ok ? "\n end-to-end grounded triage OK" : "\n pipeline assertion failed");
  process.exitCode = ok ? 0 : 1;
} catch (err) {
  console.error(" triage-demo failed:", err);
  process.exitCode = 1;
} finally {
  if (modelId) await unloadModel({ modelId }).catch(() => {});
  if (rag) await rag.close().catch(() => {});
  await shutdown();
}
