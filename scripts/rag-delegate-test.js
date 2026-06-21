import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

process.stdout.on("error", () => {});
const RUNNER = fileURLToPath(new URL("./node-runner.js", import.meta.url));
const randHex = () => randomBytes(32).toString("hex");
const seeds = {
  hub: process.env.SEED_HUB || randHex(),
  consumer: process.env.SEED_CONSUMER || randHex(),
};

function runNode(name, env) {
  const proc = spawn(process.execPath, [RUNNER], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const events = [];
  const waiters = [];
  let buf = "";
  proc.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      events.push(ev);
      console.log(`  <- [${name}]`, JSON.stringify(ev).slice(0, 220));
      for (const w of [...waiters]) if (w.pred(ev)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(ev); }
    }
  });
  return {
    proc,
    waitFor(pred, ms = 120_000) {
      const hit = events.find(pred);
      if (hit) return Promise.resolve(hit);
      return new Promise((resolve, reject) => {
        const w = { pred, resolve };
        waiters.push(w);
        setTimeout(() => {
          const k = waiters.indexOf(w);
          if (k >= 0) { waiters.splice(k, 1); reject(new Error(`[${name}] timeout`)); }
        }, ms).unref();
      });
    },
    kill() { try { proc.kill("SIGTERM"); } catch {} },
  };
}

const anyRag = (e) => e.event === "rag-result" || e.event === "rag-failed" || e.event === "error";

async function main() {
  console.log("Triage Mesh, does ragSearch delegate to the Hub?");
  console.log("seeds:", { hub: seeds.hub.slice(0, 8) + "...", consumer: seeds.consumer.slice(0, 8) + "..." });

  console.log("\n[1/3] discovering consumer identity...");
  const disc = runNode("discover", { ROLE: "discover", QVAC_HYPERSWARM_SEED: seeds.consumer });
  const consumerKey = (await disc.waitFor((e) => e.event === "identity" || e.event === "error", 90_000)).publicKey;
  if (!consumerKey) throw new Error("could not discover consumer public key");
  console.log("      consumer key:", consumerKey);

  console.log("\n[2/3] starting RAG Hub (ingest corpus on the Hub only)...");
  const hub = runNode("hub", { ROLE: "rag-provider", ALLOW: consumerKey, QVAC_HYPERSWARM_SEED: seeds.hub });
  const hubKey = (await hub.waitFor((e) => e.event === "provider-up" || e.event === "error", 300_000)).publicKey;
  if (!hubKey) throw new Error("hub failed to come up");
  console.log("      hub key:", hubKey);

  console.log("\n[3/3] consumer (no corpus) calling delegated ragSearch...");
  const consumer = runNode("consumer", {
    ROLE: "rag-consumer", PROVIDER_KEY: hubKey,
    QUERY: process.env.QUERY || "chest pain on warfarin and aspirin",
    TIMEOUT: "90000", QVAC_HYPERSWARM_SEED: seeds.consumer,
  });
  const res = await consumer.waitFor(anyRag, 150_000);

  hub.kill();

  const delegated = res.event === "rag-result" && res.ok && res.count > 0;
  const lockArtifact = res.event === "rag-failed" && /lock|worker|dht|descriptor/i.test(res.error || "");
  console.log("\n──────── VERDICT ────────");
  if (delegated) {
    console.log(`ragSearch DELEGATES , consumer retrieved ${res.count} chunks it never ingested.`);
    console.log("sample:", JSON.stringify(res.sample));
    console.log("\n-> Surprising vs. source, re-check docs/SDK_NOTES.md 'What delegates'.");
  } else if (res.event === "rag-result") {
    console.log(`ragSearch returned EMPTY (count=0), the Hub's corpus is invisible to the consumer.`);
    console.log("-> Confirms ragSearch is LOCAL-ONLY (runs against the consumer's own workspace).");
  } else if (lockArtifact) {
    console.log(`Inconclusive at runtime: single-machine ~/.qvac/.worker.lock collision (${res.error}).`);
    console.log("Two SDK workers can't share one box; a clean run needs two devices.");
  } else {
    console.log(`ragSearch did NOT delegate, ${res.event}: ${res.error || ""}`);
  }
  console.log("\n── Source-derived truth (dist/server/rpc/handler-registry.js) ──");
  console.log("`rag` and `embed` have NO delegatedHandler -> ragSearch is LOCAL-ONLY, never forwarded.");
  console.log("Only completion/loadModel/unloadModel/heartbeat/broad-cancel cross the delegate wire.");
  console.log("-> Thin consumer: bundle the PUBLIC guideline corpus + lightweight local selection");
  console.log("  (no 265 MB embed model) -> build grounded prompt -> delegate the MedPsy completion.");
  console.log("  See docs/SDK_NOTES.md §'What delegates across the P2P boundary'.");
  process.exit(delegated ? 0 : 1);
}

main().catch((err) => { console.error("\n rag-delegate-test error:", err); process.exit(1); });
