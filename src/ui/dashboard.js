import { readFileSync, existsSync, watch } from "node:fs";

const ONCE = process.argv.includes("--once");
const C = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", cyan: "\x1b[36m", white: "\x1b[97m", grey: "\x1b[90m",
  bgRed: "\x1b[41m", bgGreen: "\x1b[42m", black: "\x1b[30m",
};
const W = 74;
function pad(s, n) {
  let vis = 0, out = "";
  for (let i = 0; i < s.length;) {
    const m = s[i] === "\x1b" ? s.slice(i).match(/^\x1b\[[0-9;]*m/) : null;
    if (m) { out += m[0]; i += m[0].length; continue; }
    if (vis < n) { out += s[i]; vis++; }
    i++;
  }
  return out + (vis < n ? " ".repeat(n - vis) : "");
}
const line = (l = "├", m = "─", r = "┤") => l + m.repeat(W) + r;
const row = (s) => `│ ${pad(s, W - 2)}${C.reset} │`;
const HH = (ts) => (ts || "").slice(11, 19) || "--:--:--";

function readJsonl(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

function aggregate() {
  const hub = readJsonl("audit/hub.jsonl");
  const consumer = readJsonl("audit/consumer.jsonl");
  const all = [...hub, ...consumer].sort((a, b) => (a.ts || "").localeCompare(b.ts || ""));
  const inferences = all.filter((e) => e.kind === "inference");
  const intakes = all.filter((e) => e.kind === "intake");
  const refusals = all.filter((e) => e.kind === "refused");
  const lastHubUp = [...hub].reverse().find((e) => e.kind === "hub-up");
  const hubDown = lastHubUp && [...hub].reverse().find((e) => e.kind === "hub-down" && e.ts > lastHubUp.ts);
  const tiers = { delegated: 0, "local-fallback": 0, refused: refusals.length };
  inferences.forEach((e) => { tiers[e.tier] = (tiers[e.tier] || 0) + 1; });
  return {
    all, inferences, intakes, refusals, lastHubUp, hubLive: !!lastHubUp && !hubDown,
    cloud: inferences.reduce((n, e) => n + (e.bytesToCloud || 0), 0),
    peer: inferences.reduce((n, e) => n + (e.bytesToPeer || 0), 0),
    redacted: intakes.reduce((n, e) => n + (e.redactionTotal || 0), 0),
    leaked: intakes.reduce((n, e) => n + (e.leakedIntoSdq || 0), 0),
    tiers,
  };
}

function render() {
  const a = aggregate();
  const roster = existsSync("keys/roster.json") ? JSON.parse(readFileSync("keys/roster.json", "utf8")) : [];
  const hubKey = (existsSync("keys/hub.pub") ? readFileSync("keys/hub.pub", "utf8").trim() : a.lastHubUp?.publicKey) || ", ";
  const fw = a.lastHubUp?.firewall === "allow-all" ? `${C.yellow}ALLOW-ALL (dev)${C.reset}` : `${C.green}allow-list${C.reset}`;
  const out = [];

  out.push(C.cyan + "┌" + "─".repeat(W) + "┐" + C.reset);
  out.push(row(`${C.bold}${C.white}TRIAGE MESH${C.reset}${C.dim}, clinic-in-a-room · 0-PHI-egress${C.reset}`));
  out.push(C.cyan + line() + C.reset);

  const hubDot = a.hubLive ? `${C.green}*${C.reset}` : `${C.grey}o${C.reset}`;
  out.push(row(`${hubDot} Hub  ${C.dim}${hubKey.slice(0, 32)}...${C.reset}`));
  out.push(row(`   firewall ${fw}   roster ${C.bold}${roster.length}${C.reset} device(s)   model ${C.dim}${a.lastHubUp?.model?.slice(0, 22) || ", "}${C.reset}`));

  out.push(C.cyan + line() + C.reset);
  const cloudCell = a.cloud === 0
    ? `${C.bgGreen}${C.black}${C.bold} CLOUD BYTES: 0 ${C.reset}`
    : `${C.bgRed}${C.white}${C.bold} CLOUD BYTES: ${a.cloud}  ${C.reset}`;
  out.push(row(`${cloudCell}  ${C.dim}peer->Hub${C.reset} ${C.bold}${a.peer}${C.reset}B  ${C.dim}PHI redacted${C.reset} ${C.bold}${a.redacted}${C.reset}  ${C.dim}leaked${C.reset} ${a.leaked === 0 ? C.green : C.red}${a.leaked}${C.reset}`));

  out.push(C.cyan + line() + C.reset);
  const lamp = (on, col, label, n) => `${on ? col : C.grey}*${C.reset} ${on ? C.bold : C.grey}${label}${C.reset} ${C.dim}${n}${C.reset}`;
  out.push(row(`${lamp(a.tiers.delegated > 0, C.green, "delegated", a.tiers.delegated)}   ${lamp(a.tiers["local-fallback"] > 0, C.yellow, "fallback", a.tiers["local-fallback"])}   ${lamp(a.tiers.refused > 0, C.red, "refused", a.tiers.refused)}`));

  const lastRefuse = a.refusals[a.refusals.length - 1];
  if (lastRefuse) {
    out.push(C.cyan + line() + C.reset);
    out.push(row(`${C.bgRed}${C.white}${C.bold}  REFUSED ${C.reset} ${C.red}un-rostered peer rejected at the handshake, 0 tokens served${C.reset}`));
    out.push(row(`   ${C.dim}${lastRefuse.byPolicy ? "by firewall policy (found but PEER_CONNECTION_FAILED)" : (lastRefuse.error || "").slice(0, 54)}${C.reset}`));
  }

  out.push(C.cyan + line() + C.reset);
  out.push(row(`${C.dim}recent${C.reset}  ${C.grey}time      kind/tier        tok   tps   peerB  notes${C.reset}`));
  const recent = a.all.slice(-7);
  if (!recent.length) out.push(row(`${C.dim}  (no activity yet, run the Hub + a consumer)${C.reset}`));
  for (const e of recent) {
    if (e.kind === "inference") {
      const col = e.tier === "delegated" ? C.green : C.yellow;
      out.push(row(`${C.grey}${HH(e.ts)}${C.reset}  ${col}${pad(e.tier, 14)}${C.reset} ${pad(String(e.tokens ?? ", "), 4)} ${pad(String(e.tps ?? ", "), 5)} ${pad(String(e.bytesToPeer ?? 0), 6)} ${C.dim}${(e.citations || []).join(",")}${C.reset}`));
    } else if (e.kind === "intake") {
      out.push(row(`${C.grey}${HH(e.ts)}${C.reset}  ${C.cyan}${pad("intake/de-id", 14)}${C.reset} ${C.dim}${pad("", 11)}${C.reset} ${C.dim}redacted ${e.redactionTotal}, leaked ${e.leakedIntoSdq}${C.reset}`));
    } else if (e.kind === "refused") {
      out.push(row(`${C.grey}${HH(e.ts)}${C.reset}  ${C.red}${pad("refused", 14)}${C.reset} ${C.dim}${pad("", 11)}${C.reset} ${C.red}${pad("0", 6)}${C.reset} ${C.dim}firewall${C.reset}`));
    } else if (e.kind === "hub-up") {
      out.push(row(`${C.grey}${HH(e.ts)}${C.reset}  ${C.green}${pad("hub-up", 14)}${C.reset} ${C.dim}${e.firewall}, roster ${e.rostered}${C.reset}`));
    }
  }

  out.push(C.cyan + "└" + "─".repeat(W) + "┘" + C.reset);
  out.push(`${C.dim}  ${ONCE ? "snapshot" : "live, Ctrl-C to exit"} · research/education, not a medical device${C.reset}`);

  const frame = out.join("\n");
  if (!ONCE) process.stdout.write("\x1b[2J\x1b[H");
  process.stdout.write(frame + "\n");
}

render();
if (!ONCE) {
  let t;
  const schedule = () => { clearTimeout(t); t = setTimeout(render, 250); };
  for (const f of ["audit/hub.jsonl", "audit/consumer.jsonl"]) {
    try { watch(f, schedule); } catch { }
  }
  try { watch("audit", schedule); } catch { }
  process.on("SIGINT", () => { process.stdout.write(C.reset + "\n"); process.exit(0); });
  setInterval(() => {}, 1 << 30);
}
