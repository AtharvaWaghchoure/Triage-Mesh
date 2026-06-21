import { writeFileSync, mkdirSync } from "node:fs";
import { prepareIdentity } from "../identity/launch.js";
import { createRoster } from "../identity/roster.js";
import { createAuditLog } from "../privacy/audit.js";

const id = prepareIdentity("hub");
const { startHub } = await import("./provider.js");
const { MODELS } = await import("../models.js");

const audit = createAuditLog("audit/hub.jsonl");
const roster = createRoster();
const allowAll = process.env.ALLOW_ALL === "1";
const allowKeys = roster.keys();
const modelKey = process.env.MODEL || "tiny";
const modelSrc = process.env.QVAC_MEDPSY_SRC || MODELS[modelKey];
const modelLabel = process.env.QVAC_MEDPSY_SRC
  ? `MedPsy (${process.env.QVAC_MEDPSY_SRC})`
  : `${modelKey}, dev stand-in (set QVAC_MEDPSY_SRC for the real model)`;

if (!modelSrc) {
  console.error(`Unknown MODEL "${modelKey}". Options: ${Object.keys(MODELS).join(", ")}`);
  process.exit(1);
}
if (!allowAll && allowKeys.length === 0) {
  console.warn(
    " Roster is EMPTY, no consumer can connect.\n" +
    "  Enroll a device:  npm run enroll        (then restart the Hub)\n" +
    "  Or for dev:        ALLOW_ALL=1 npm run hub\n"
  );
}

let lastPct = -1;
console.log(`> Clinic Hub starting, model: ${modelLabel}${id.isolated ? `  [isolated ~/.qvac: ${id.homeDir}]` : ""}`);
const loadStart = performance.now();
const hub = await startHub({
  modelSrc,
  mode: allowAll ? "deny" : "allow",
  allowKeys: allowAll ? [] : allowKeys,
  modelConfig: { ctx_size: Number(process.env.CTX || 4096) },
  onProgress: (p) => {
    const pct = Math.floor(p?.percentage ?? 0);
    if (pct !== lastPct) { lastPct = pct; process.stdout.write(`\r  loading model... ${pct}%   `); }
  },
});
const modelLoadMs = Math.round(performance.now() - loadStart);

mkdirSync("keys", { recursive: true });
writeFileSync("keys/hub.pub", hub.publicKey + "\n");
audit.event("model-load", { tier: "hub", model: modelLabel, publicKey: hub.publicKey, loadMs: modelLoadMs });

process.stdout.write("\n");
console.log("══════════════════════════════════════════════════════════════");
console.log("  Clinic Hub is LIVE");
console.log("   public key :", hub.publicKey);
console.log("   firewall   :", allowAll
  ? "ALLOW-ALL (dev, any peer can delegate)"
  : `allow-list, ${allowKeys.length} rostered device${allowKeys.length === 1 ? "" : "s"}`);
console.log("   model      :", modelLabel);
console.log("   wrote      : keys/hub.pub  (a consumer on this machine reads it automatically)");
console.log("══════════════════════════════════════════════════════════════");
console.log("  Connect a consumer:   npm run consumer            (same machine, auto-reads keys/hub.pub)");
console.log(`                        HUB_KEY=${hub.publicKey} npm run consumer   (another machine)`);
console.log("  Resilience: pull the WAN cable, rostered peers keep working on the LAN/local DHT.");
audit.event("hub-up", {
  publicKey: hub.publicKey,
  firewall: allowAll ? "allow-all" : "roster",
  rostered: allowKeys.length,
  model: modelLabel,
});

let stopping = false;
const shutdown = async (sig) => {
  if (stopping) return; stopping = true;
  console.log(`\n${sig}, shutting down Hub...`);
  audit.event("model-unload", { tier: "hub", model: modelLabel, publicKey: hub.publicKey });
  audit.event("hub-down", { signal: sig });
  try { await hub.stop(); } catch { }
  process.exit(0);
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
setInterval(() => {}, 1 << 30);
