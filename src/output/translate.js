import { loadModel, unloadModel, translate, qvac } from "../sdk/qvac.js";

export const TTS_SPEAKABLE = ["en", "es", "fr", "ko", "pt"];

export function resolveBergamotPair(from, to) {
  const name = `BERGAMOT_${String(from).toUpperCase()}_${String(to).toUpperCase()}`;
  return { name, src: qvac?.[name] };
}

export function buildTranslateParams({ modelId, text, to, from, context, modelType = "nmt", stream = false }) {
  if (modelType === "llm") {
    return { modelId, text: String(text), stream, modelType: "llm", to, ...(from ? { from } : {}), ...(context ? { context } : {}) };
  }
  return { modelId, text: String(text), stream, modelType: "nmt" };
}

export async function runTranslate({ text, to, from = "en", context, modelType = "nmt", modelSrc, llmModelId, stream = false, onProgress, onToken } = {}) {
  if (!text || !String(text).trim()) throw new Error("runTranslate: empty text");
  if (!to) throw new Error("runTranslate: missing target language 'to'");

  let modelId = llmModelId, loaded = false, pairName = null, src = modelSrc;
  if (!modelId) {
    if (modelType === "nmt" && !src) {
      const pair = resolveBergamotPair(from, to);
      pairName = pair.name;
      if (!pair.src) throw new Error(`runTranslate: no Bergamot model for ${from}->${to} (${pair.name}); provide modelSrc or use modelType:"llm"`);
      src = pair.src;
    }
    if (!src) throw new Error("runTranslate: modelSrc (or llmModelId) required");
    const loadOpts = { modelSrc: src, onProgress };
    if (modelType === "nmt") {
      loadOpts.modelType = "nmt";
      loadOpts.modelConfig = { engine: "Bergamot", from, to };
    }
    modelId = await loadModel(loadOpts);
    loaded = true;
  }
  try {
    const run = translate(buildTranslateParams({ modelId, text, to, from, context, modelType, stream }));
    let out = "";
    if (stream && run?.tokenStream?.[Symbol.asyncIterator]) {
      for await (const tok of run.tokenStream) { if (tok) { out += tok; onToken?.(tok); } }
    }
    if (!out) out = (await run?.text) || "";
    return { text: String(out).trim(), from, to, modelType, model: pairName, provenance: "translate" };
  } finally {
    if (loaded) await unloadModel({ modelId }).catch(() => {});
  }
}
