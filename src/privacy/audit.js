import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function createAuditLog(path = "audit/run.jsonl") {
  mkdirSync(dirname(path), { recursive: true });

  function record(entry) {
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
    appendFileSync(path, line + "\n");
    return entry;
  }

  return {
    path,
    record,

    inference({ tier, model, promptHash, tokens, ttftMs, tps, bytesToCloud = 0, bytesToPeer = 0, citations = [], adapter = null }) {
      return record({
        kind: "inference",
        tier, model, promptHash, tokens, ttftMs, tps,
        bytesToCloud, bytesToPeer, citations, adapter,
      });
    },
    event(kind, data = {}) {
      return record({ kind, ...data });
    },
  };
}

export async function promptHash(text) {
  const { createHash } = await import("node:crypto");
  return "sha256:" + createHash("sha256").update(String(text)).digest("hex").slice(0, 16);
}
