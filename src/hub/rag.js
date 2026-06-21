import { loadModel, unloadModel, ragIngest, ragSearch } from "../sdk/qvac.js";

export async function initRag({ modelSrc, workspace = "clinic", onProgress } = {}) {
  const modelId = await loadModel({ modelSrc, onProgress });
  return {
    modelId,
    workspace,

    async ingest(documents) {
      return ragIngest({ modelId, workspace, documents });
    },

    async search(query, topK = 6) {
      const res = await ragSearch({ modelId, workspace, query, topK });
      return (res || []).map((r) => ({
        text: r.content ?? r.text ?? r.document ?? r.chunk ?? "",
        score: r.score ?? r.similarity ?? r.distance,
        id: r.id,
      }));
    },
    async close() {
      try { await unloadModel({ modelId }); } catch { }
    },
  };
}
