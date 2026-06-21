import { loadModel, unloadModel, ocr } from "../sdk/qvac.js";
import { MODELS } from "../models.js";

export async function runOCR({ imagePath, langList = ["en"], useGPU = false, onProgress } = {}) {
  const modelId = await loadModel({
    modelSrc: MODELS.ocr,
    modelConfig: { langList, useGPU, magRatio: 1.5, lowConfidenceThreshold: 0.3, defaultRotationAngles: [] },
    onProgress,
  });
  try {
    const { blocks } = ocr({ modelId, image: imagePath, options: { paragraph: false } });
    const result = (await blocks) || [];
    const ordered = [...result].sort((a, b) => {
      const ay = a.bbox?.[1] ?? 0, by = b.bbox?.[1] ?? 0;
      if (Math.abs(ay - by) > 12) return ay - by;
      return (a.bbox?.[0] ?? 0) - (b.bbox?.[0] ?? 0);
    });
    const text = ordered.map((b) => b.text).join("\n");
    const meanConf = result.length
      ? result.reduce((s, b) => s + (b.confidence ?? 0), 0) / result.length
      : 0;
    return { text, blocks: ordered, provenance: "ocr", confidence: Number(meanConf.toFixed(3)) };
  } finally {
    await unloadModel({ modelId }).catch(() => {});
  }
}
