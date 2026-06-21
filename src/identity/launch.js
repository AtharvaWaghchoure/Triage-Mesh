import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

const KEY_DIR = "keys";

export function ensureSeed(name) {
  if (process.env.QVAC_HYPERSWARM_SEED) return process.env.QVAC_HYPERSWARM_SEED.trim();
  mkdirSync(KEY_DIR, { recursive: true });
  const file = join(KEY_DIR, `${name}.seed`);
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  const seed = randomBytes(32).toString("hex");
  writeFileSync(file, seed + "\n");
  return seed;
}

// Must run BEFORE any @qvac/sdk import: the SDK snapshots QVAC_HYPERSWARM_SEED (its P2P identity) at load.
export function prepareIdentity(role) {
  const seed = ensureSeed(role);
  process.env.QVAC_HYPERSWARM_SEED = seed;

  let homeDir = null;
  if (process.env.QVAC_ISOLATE === "1" && !process.env.SNAP_USER_COMMON) {
    homeDir = resolve(KEY_DIR, "home", role);
    mkdirSync(homeDir, { recursive: true });
    process.env.SNAP_USER_COMMON = homeDir;
  }
  return { role, seed, isolated: !!homeDir, homeDir };
}
