import { loadModel, completion, unloadModel, streamText, shutdown } from "../src/sdk/qvac.js";
import { createAuditLog, promptHash } from "../src/privacy/audit.js";

const { MODELS, llmModelType } = await import("../src/models.js");
const modelKey = process.env.MODEL || "small";
const modelSrc = process.env.QVAC_MEDPSY_SRC || MODELS[modelKey];
const modelLabel = process.env.QVAC_MEDPSY_SRC ? "MedPsy (env)" : modelKey;
if (!modelSrc) {
  console.error(`Unknown MODEL "${modelKey}". Options: ${Object.keys(MODELS).join(", ")}`);
  process.exit(1);
}

const audit = createAuditLog("audit/smoke.jsonl");
const PROMPT = "In one sentence, what is a triage nurse?";

try {
  console.log(`Loading model: ${modelLabel}...`);
  const modelId = await loadModel({
    modelSrc,
    ...llmModelType(modelSrc),
    onProgress: (p) => process.stdout.write(`\rload ${(p?.percentage ?? 0).toFixed?.(0) ?? "?"}%   `),
  });
  console.log("\nGenerating...\n");

  const t0 = performance.now();
  let firstTokenMs = null;
  let tokenCount = 0;

  const run = completion({
    modelId,
    history: [{ role: "user", content: PROMPT }],
    stream: true,
  });

  await streamText(run, (piece) => {
    if (firstTokenMs === null) firstTokenMs = performance.now() - t0;
    tokenCount++;
    process.stdout.write(piece);
  });

  const totalMs = performance.now() - t0;
  const tps = tokenCount / (totalMs / 1000);
  console.log("\n");

  audit.inference({
    tier: "LOCAL-SMOKE",
    model: modelLabel,
    promptHash: await promptHash(PROMPT),
    tokens: tokenCount,
    ttftMs: Math.round(firstTokenMs ?? 0),
    tps: Number(tps.toFixed(2)),
    bytesToCloud: 0,
  });
  console.log(` smoke ok, TTFT ${Math.round(firstTokenMs)}ms, ${tps.toFixed(1)} tok/s, log: ${audit.path}`);

  await unloadModel({ modelId });
} catch (err) {
  console.error("\n smoke failed:", err);
  process.exitCode = 1;
} finally {
  await shutdown();
}
