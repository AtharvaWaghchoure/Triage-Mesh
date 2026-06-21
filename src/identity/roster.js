import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const ROSTER_FILE = "keys/roster.json";

export function createRoster(file = ROSTER_FILE) {
  mkdirSync(dirname(file), { recursive: true });
  let entries = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  const save = () => writeFileSync(file, JSON.stringify(entries, null, 2));

  return {

    keys: () => entries.map((e) => e.publicKey),
    list: () => [...entries],
    has: (publicKey) => entries.some((e) => e.publicKey === publicKey),
    add(name, publicKey) {
      if (entries.some((e) => e.publicKey === publicKey)) return false;
      entries.push({ name, publicKey, addedAt: new Date().toISOString() });
      save();
      return true;
    },

    remove(nameOrKey) {
      const before = entries.length;
      entries = entries.filter((e) => e.name !== nameOrKey && e.publicKey !== nameOrKey);
      if (entries.length !== before) save();
      return before - entries.length;
    },
  };
}
