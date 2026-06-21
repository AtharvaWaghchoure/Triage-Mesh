import { shutdown } from "../src/sdk/qvac.js";
import { MODELS } from "../src/models.js";
import { initRag } from "../src/hub/rag.js";
import { CLINIC_GUIDELINES } from "../src/hub/guidelines.js";

const modelSrc = process.env.EMBED === "large" ? MODELS.embeddings : MODELS.embeddingsSmall;

try {
  const rag = await initRag({ modelSrc, workspace: "clinic-test" });
  console.log(`ingesting ${CLINIC_GUIDELINES.length} guidelines...`);
  await rag.ingest(CLINIC_GUIDELINES);

  const q = "patient on warfarin and aspirin with chest pain and sweating";
  const hits = await rag.search(q, 3);
  console.log("\nquery:", q, "\n");
  for (const h of hits) {
    const s = typeof h.score === "number" ? h.score.toFixed(3) : h.score;
    console.log(`  [${s}] ${String(h.text).slice(0, 96)}...`);
  }

  const ok = hits.length > 0 && hits.some((h) => /warfarin|coronary|chest|bleeding/i.test(h.text));
  console.log(ok ? "\n RAG retrieves relevant guidelines" : "\n RAG returned nothing relevant");
  await rag.close();
  process.exitCode = ok ? 0 : 1;
} catch (err) {
  console.error(" rag-test failed:", err);
  process.exitCode = 1;
} finally {
  await shutdown();
}
