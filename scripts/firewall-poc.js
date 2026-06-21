import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

process.stdout.on("error", () => {});
const RUNNER = fileURLToPath(new URL("./node-runner.js", import.meta.url));
const randHex = () => randomBytes(32).toString("hex");
const seeds = {
  hub: process.env.SEED_HUB || randHex(),
  good: process.env.SEED_GOOD || randHex(),
  bad: process.env.SEED_BAD || randHex(),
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
      console.log(`  <- [${name}]`, JSON.stringify(ev).slice(0, 200));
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

const anyResult = (e) => e.event === "result" || e.event === "refused" || e.event === "error";

async function main() {
  console.log("Triage Mesh, firewall PoC");
  console.log("seeds:", { hub: seeds.hub.slice(0, 8) + "...", good: seeds.good.slice(0, 8) + "...", bad: seeds.bad.slice(0, 8) + "..." });

  console.log("\n[1/4] discovering rostered consumer identity...");
  const disc = runNode("discover", { ROLE: "discover", QVAC_HYPERSWARM_SEED: seeds.good });
  const goodKey = (await disc.waitFor((e) => e.event === "identity" || e.event === "error", 90_000)).publicKey;
  if (!goodKey) throw new Error("could not discover consumer public key");
  console.log("      rostered key:", goodKey);

  console.log("\n[2/4] starting Hub (firewall allow = [rostered key])...");
  const hub = runNode("hub", { ROLE: "provider", MODEL: process.env.MODEL || "tiny", ALLOW: goodKey, QVAC_HYPERSWARM_SEED: seeds.hub });
  const hubKey = (await hub.waitFor((e) => e.event === "provider-up" || e.event === "error", 240_000)).publicKey;
  console.log("      hub key:", hubKey);

  console.log("\n[3/4] rostered consumer delegating to Hub...");
  const good = runNode("good", { ROLE: "consumer", PROVIDER_KEY: hubKey, PROMPT: "Reply with the single word OK.", TIMEOUT: "90000", QVAC_HYPERSWARM_SEED: seeds.good });
  const goodRes = await good.waitFor(anyResult, 150_000);

  console.log("\n[4/4] UN-rostered consumer attempting to delegate...");
  const bad = runNode("bad", { ROLE: "consumer", PROVIDER_KEY: hubKey, PROMPT: "Reply with OK.", TIMEOUT: "45000", QVAC_HYPERSWARM_SEED: seeds.bad });
  const badRes = await bad.waitFor(anyResult, 90_000);

  hub.kill();

  const pass = goodRes.event === "result" && goodRes.ok && badRes.event !== "result";
  console.log("\n──────── VERDICT ────────");
  console.log("rostered :", goodRes.event === "result" ? `SERVED (${goodRes.tokens} tokens)` : `NOT served (${goodRes.event})`);
  console.log("un-rostered:", badRes.event !== "result" ? `REFUSED (${badRes.event})` : "WRONGLY SERVED");
  console.log(pass
    ? "\n FIREWALL POC PASS, rostered served, un-rostered refused, 0 tokens to the stranger."
    : "\n FAIL, inspect the events above.");
  process.exit(pass ? 0 : 1);
}

main().catch((err) => { console.error("\n poc error:", err); process.exit(1); });
