import { completion } from "../sdk/qvac.js";
import { streamText } from "../sdk/qvac.js";
import { TRIAGE_RESPONSE_FORMAT, buildTriagePrompt } from "./schema.js";
import { applyGuardrails } from "./guardrails.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function triage({ modelId, sdq, references = [], onToken }) {
  const history = buildTriagePrompt(sdq, references);
  const params = {
    modelId,
    history,
    stream: true,
    responseFormat: TRIAGE_RESPONSE_FORMAT,
    generationParams: {
      predict: Number(process.env.PREDICT || 900), repeat_penalty: 1.15,
      ...(process.env.SEED ? { seed: Number(process.env.SEED) } : {}),
    },
  };

  // A single Hub model serves one completion at a time; concurrent delegations (fan-out) get an empty
  // result while it is busy. Retry with backoff until free. Sequential paths succeed on attempt 0.
  // A sub-busyMs return that is non-empty but unparseable is a real model failure, not a collision.
  const deadline = Date.now() + Number(process.env.TRIAGE_BUSY_TIMEOUT || 120000);
  const busyMs = Number(process.env.TRIAGE_BUSY_MS || 2000);
  let attempts = 0;
  for (;;) {
    attempts++;
    const t = Date.now();
    const text = ((await streamText(completion(params), onToken)) || "").trim();
    const fast = Date.now() - t < busyMs;
    if (text) {
      try { return applyGuardrails(JSON.parse(text), sdq); }
      catch (e) {
        if (!fast) throw new Error("Triage model did not return valid JSON: " + text.slice(0, 200));
      }
    }
    if (Date.now() >= deadline) break;
    await sleep(500 + Math.floor(Math.random() * 1500));
  }
  throw new Error(`Triage: Hub model stayed busy/saturated after ${attempts} retries.`);
}
