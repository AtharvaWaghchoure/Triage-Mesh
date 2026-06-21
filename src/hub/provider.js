import { loadModel, startQVACProvider, stopQVACProvider, unloadModel } from "../sdk/qvac.js";
import { llmModelType } from "../models.js";

export async function startHub({ modelSrc, allowKeys = [], mode = "allow", modelConfig = { ctx_size: 4096 }, onProgress } = {}) {
  const modelId = await loadModel({ modelSrc, modelConfig, onProgress, ...llmModelType(modelSrc) });

  // mode "deny" with an empty allowKeys list allows everyone (dev only); "allow" + roster is the real path.
  const res = await startQVACProvider({
    firewall: { mode, publicKeys: allowKeys },
  });
  if (!res?.success) throw new Error("startQVACProvider returned success=false");

  return {
    modelId,
    publicKey: res.publicKey,
    async stop() {
      try { await stopQVACProvider(); } catch { }
      try { await unloadModel({ modelId }); } catch { }
    },
  };
}
