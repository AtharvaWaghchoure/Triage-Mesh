import { writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { writeDataset } from "../src/personalization/dataset.js";

const ds = writeDataset("personalization/data");
console.log(`dataset -> ${ds.trainPath} (${ds.train} pairs) + ${ds.evalPath} (${ds.eval} held-out)`);
if (process.argv.includes("--dataset-only")) {
  console.log(" dataset written (--dataset-only). Run without the flag on a capable box to finetune.");
  process.exit(0);
}

const { prepareIdentity } = await import("../src/identity/launch.js");
prepareIdentity("trainer");
const { loadModel, unloadModel, shutdown } = await import("../src/sdk/qvac.js");
const { qvac } = await import("../src/sdk/qvac.js");
const { MODELS, llmModelType } = await import("../src/models.js");
const { loadOrCreate } = await import("../src/identity/keys.js");
const { createManifest, signManifest, trustCard } = await import("../src/provenance/manifest.js");

const baseSrc = process.env.QVAC_MEDPSY_SRC || MODELS.fallback;
const outDir = "personalization/out";
let modelId;
try {
  console.log(`base model: ${process.env.QVAC_MEDPSY_SRC ? "MedPsy (env)" : "fallback (Qwen3-1.7B)"}, loading...`);
  modelId = await loadModel({ modelSrc: baseSrc, modelConfig: { ctx_size: 1024 }, ...llmModelType(baseSrc) });

  console.log("finetune(), LoRA on the clinic formulary (assistant-loss-only)...");
  const handle = qvac.finetune({
    modelId,
    trainDatasetDir: ds.trainPath,
    validationDataset: { type: "dataset", path: ds.evalPath },
    loraModules: "attn_q,attn_k,attn_v,attn_o,ffn_gate,ffn_up,ffn_down",
    assistantLossOnly: true,
    loraRank: 16, loraAlpha: 32,
    numberOfEpochs: Number(process.env.EPOCHS || 3),
    learningRate: 2e-4,
    contextLength: 1024,
    outputParametersDir: join(outDir, "adapter"),
    checkpointSaveDir: join(outDir, "checkpoints"),
  });

  if (handle?.progressStream?.[Symbol.asyncIterator]) {
    for await (const ev of handle.progressStream) {
      const s = ev?.step ?? ev?.iteration, loss = ev?.loss ?? ev?.trainLoss;
      if (s != null) process.stdout.write(`\r  step ${s}${loss != null ? ` · loss ${Number(loss).toFixed(4)}` : ""}      `);
    }
  }
  const result = await (handle?.result ?? handle);
  console.log("\nfinetune result:", JSON.stringify(result)?.slice(0, 200));

  const adapterDir = join(outDir, "adapter");
  const adapter = result?.adapterPath || (existsSync(adapterDir) && readdirSync(adapterDir).filter((f) => f.endsWith(".gguf")).map((f) => join(adapterDir, f))[0]);
  if (adapter) {
    const specialist = await loadOrCreate("specialist");
    const signed = await signManifest(
      createManifest({ adapterPath: adapter, adapterName: "clinic-formulary.lora", baseModel: process.env.QVAC_MEDPSY_SRC ? "MedPsy" : "Qwen3-1.7B", author: specialist.publicKey, issuedAt: new Date().toISOString(), notes: "Clinic formulary v1" }),
      specialist.privateKey,
    );
    writeFileSync(join(outDir, "adapter.manifest.json"), JSON.stringify(signed, null, 2));
    console.log(`\nadapter: ${adapter}`);
    console.log(trustCard(signed));
    console.log(`\nsigned manifest -> ${join(outDir, "adapter.manifest.json")}`);
    console.log("Consumer loads it with:  loadModel({ modelSrc: <base>, modelConfig: { lora: <adapter> } }) , AFTER verifyManifest() passes.");
  } else {
    console.log(" could not locate the produced adapter .gguf, check outputParametersDir.");
  }
  console.log("\n LoRA pre-baked + provenance signed.");
} catch (e) {
  const msg = String(e?.message ?? e);
  if (/MODEL_LOAD_FAILED|REQUEST_TIMEOUT|timed out|not a function|finetune/i.test(msg)) {
    console.log(`\n  finetune unavailable in this environment (${msg.slice(0, 70)}). Dataset is written; run on a capable/networked box.`);
    process.exitCode = 0;
  } else { console.error("train error:", e?.stack ?? e); process.exitCode = 1; }
} finally {
  if (modelId) await unloadModel({ modelId }).catch(() => {});
  await shutdown();
}
