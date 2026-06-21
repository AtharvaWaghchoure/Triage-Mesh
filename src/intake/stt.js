import { loadModel, unloadModel, transcribe } from "../sdk/qvac.js";
import { MODELS } from "../models.js";

export async function runSTT({ audioPath, diarize = false, onProgress } = {}) {
  const tdtId = await loadModel({
    modelSrc: MODELS.sttTranscribe,
    modelType: "parakeet-transcription",
    onProgress,
  });
  let text;
  try {
    text = await transcribe({ modelId: tdtId, audioChunk: audioPath });
  } finally {
    await unloadModel({ modelId: tdtId }).catch(() => {});
  }

  let segments;
  if (diarize) {
    const sfId = await loadModel({ modelSrc: MODELS.sttDiarize });
    try {
      segments = parseDiarization(await transcribe({ modelId: sfId, audioChunk: audioPath }));
    } catch { } finally {
      await unloadModel({ modelId: sfId }).catch(() => {});
    }
  }

  return { text: String(text || "").trim(), segments, provenance: "stt" };
}

function parseDiarization(text) {
  const segs = [];
  for (const line of String(text).split("\n")) {
    const m = line.match(/Speaker (\d+):\s*([\d.]+)s\s*-\s*([\d.]+)s/i);
    if (m) segs.push({ speaker: +m[1], start: +m[2], end: +m[3] });
  }
  return segs;
}
