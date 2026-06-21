
const PRIVATE = [
  /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./,
  /^127\./, /^169\.254\./, /^::1$/, /^fe80:/i, /^f[cd][0-9a-f]{2}:/i,
];

export function isLanAddress(ip = "") {
  return PRIVATE.some((re) => re.test(ip));
}

export function createByteCounter() {
  let cloudBytes = 0;
  let peerBytes = 0;
  return {
    addPeerBytes(n) { peerBytes += n; },
    addCloudBytes(n) { cloudBytes += n; },
    get cloud() { return cloudBytes; },
    get peer() { return peerBytes; },
    assertNoCloud() {
      if (cloudBytes !== 0) throw new Error(`PRIVACY VIOLATION: ${cloudBytes} bytes to cloud`);
    },
    summary() { return { bytesToCloud: cloudBytes, bytesToPeer: peerBytes }; },
  };
}

export async function scanSockets() {
  try {
    const { execSync } = await import("node:child_process");
    const ours = ownProcessTree(execSync);
    const out = execSync("ss -tnp 2>/dev/null || true", { encoding: "utf8" });
    return out
      .split("\n")
      .filter((l) => /ESTAB/.test(l))
      .map((l) => {
        const pids = [...l.matchAll(/pid=(\d+)/g)].map((m) => Number(m[1]));
        const m = l.match(/\s(\d+\.\d+\.\d+\.\d+|\[[0-9a-f:]+\]):\d+\s+users/i);
        const peer = m?.[1]?.replace(/[[\]]/g, "") ?? "";
        return { peer, pids };
      })
      .filter(({ peer, pids }) => peer && !isLanAddress(peer) && pids.some((p) => ours.has(p)))
      .map(({ peer, pids }) => ({ peer, pid: pids.find((p) => ours.has(p)) }));
  } catch {
    return [];
  }
}

function ownProcessTree(execSync) {
  const pids = new Set([process.pid]);
  try {
    let frontier = [process.pid];
    while (frontier.length) {
      const next = [];
      for (const p of frontier) {
        const out = execSync(`pgrep -P ${p} 2>/dev/null || true`, { encoding: "utf8" });
        for (const line of out.split("\n")) {
          const cp = Number(line.trim());
          if (cp && !pids.has(cp)) { pids.add(cp); next.push(cp); }
        }
      }
      frontier = next;
    }
  } catch { }
  return pids;
}
