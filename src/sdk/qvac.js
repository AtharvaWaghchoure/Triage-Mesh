import * as qvac from "@qvac/sdk";

export const {
  loadModel,
  completion,
  unloadModel,
  startQVACProvider,
  stopQVACProvider,
  heartbeat,
  embed,
  ragIngest,
  ragSearch,
  finetune,
  transcribe,
  transcribeStream,
  ocr,
  translate,
  textToSpeech,
  downloadAsset,
  getModelInfo,
  modelRegistryList,
  modelRegistrySearch,
  cancel,
  close,
} = qvac;

export { qvac };

export async function streamText(run, onToken) {
  let full = "";
  if (run?.tokenStream?.[Symbol.asyncIterator]) {
    for await (const tok of run.tokenStream) {
      if (typeof tok === "string" && tok) { full += tok; onToken?.(tok); }
    }
  } else if (run?.events?.[Symbol.asyncIterator]) {
    for await (const ev of run.events) {
      if (ev?.type === "text" && ev.text) { full += ev.text; onToken?.(ev.text); }
    }
  }
  if (!full) {
    try { full = (await run?.text) || (await run?.final)?.content || ""; } catch { }
  }
  return full;
}

export async function findModel(query) {
  try {
    const res = await modelRegistrySearch?.({ query });
    return Array.isArray(res) ? res[0] : res;
  } catch (err) {
    console.warn(`[qvac] modelRegistrySearch("${query}") failed:`, err?.message ?? err);
    return null;
  }
}

export async function shutdown() {
  try {
    await close?.();
  } catch {

  }
}
