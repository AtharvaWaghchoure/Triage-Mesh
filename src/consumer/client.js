import { loadModel, completion, unloadModel, heartbeat, streamText } from "../sdk/qvac.js";
import { llmModelType } from "../models.js";

export async function connectToHub({ providerPublicKey, modelSrc, modelConfig = { ctx_size: 4096 }, fallbackToLocal = true, timeout = 60000 }) {
  return loadModel({
    modelSrc,
    modelConfig,
    ...llmModelType(modelSrc),
    delegate: { providerPublicKey, fallbackToLocal, timeout },
  });
}

export async function ask(modelId, prompt, { onToken } = {}) {
  const run = completion({
    modelId,
    history: [{ role: "user", content: prompt }],
    stream: true,
  });
  return streamText(run, onToken);
}

export async function hubAlive(modelId) {
  try {
    const r = await heartbeat({ modelId });
    return r?.ok ?? r === true ?? Boolean(r);
  } catch {
    return false;
  }
}

export async function disconnect(modelId) {
  // No-op by design: the SDK does not ref-count delegated loads, so unloadModel() here would unload
  // the Hub's SHARED model and break other consumers mid-completion. The Hub owns its model lifecycle.
  void modelId;
}
