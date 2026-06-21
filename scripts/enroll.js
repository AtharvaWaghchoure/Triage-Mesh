import { createRoster } from "../src/identity/roster.js";

const roster = createRoster();
let publicKey = (process.env.KEY || "").trim();
let name = process.env.NAME || process.env.ROLE || "consumer";

if (!publicKey) {
  const { prepareIdentity } = await import("../src/identity/launch.js");
  const role = process.env.ROLE || "consumer";
  name = process.env.NAME || role;
  prepareIdentity(role);
  const { startQVACProvider, stopQVACProvider, close } = await import("@qvac/sdk");
  const res = await startQVACProvider({});
  publicKey = res?.publicKey;
  await stopQVACProvider?.().catch(() => {});
  await close?.().catch(() => {});
}

if (!/^[0-9a-f]{64}$/i.test(publicKey || "")) {
  console.error(`Refusing to enroll a malformed key: ${JSON.stringify(publicKey)}`);
  console.error("Pass KEY=<64-hex>, or run on the device itself with no KEY to derive it.");
  process.exit(1);
}

const added = roster.add(name, publicKey);
console.log(added ? ` enrolled "${name}"` : `- "${publicKey.slice(0, 16)}..." already on the roster`);
console.log(`  key    : ${publicKey}`);
console.log(`  roster : ${roster.list().length} device(s), ${roster.list().map((e) => e.name).join(", ")}`);
console.log("  -> restart the Hub so the firewall picks up the change.");
process.exit(0);
