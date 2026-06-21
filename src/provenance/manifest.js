import { sign, verify } from "../identity/keys.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const enc = (s) => new TextEncoder().encode(s);

export const sha256File = (path) => "sha256:" + createHash("sha256").update(readFileSync(path)).digest("hex");
export const sha256Bytes = (buf) => "sha256:" + createHash("sha256").update(buf).digest("hex");

function stable(o) {
  if (Array.isArray(o)) return "[" + o.map(stable).join(",") + "]";
  if (o && typeof o === "object") return "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + stable(o[k])).join(",") + "}";
  return JSON.stringify(o);
}

export function createManifest({ adapterPath, adapterName, baseModel = "MedPsy-4B", author, issuedAt, notes = "" }) {
  return {
    type: "qvac-triage-adapter-manifest",
    v: 1,
    adapter: { name: adapterName ?? adapterPath.split("/").pop(), sha256: sha256File(adapterPath) },
    baseModel,
    author,
    issuedAt,
    notes,
  };
}

export async function signManifest(body, privateKeyHex) {
  return { ...body, signature: await sign(privateKeyHex, enc(stable(body))) };
}

export async function verifyManifest(signed, { adapterPath, trustedKeys } = {}) {
  const { signature, ...body } = signed;
  const checks = {
    signature: signature ? await verify(body.author, signature, enc(stable(body))) : false,
    adapterIntact: adapterPath ? sha256File(adapterPath) === body.adapter?.sha256 : null,
    authorTrusted: trustedKeys ? trustedKeys.includes(body.author) : null,
  };
  let reason = "ok";
  if (!checks.signature) reason = "bad signature";
  else if (checks.adapterIntact === false) reason = "adapter tampered (hash mismatch)";
  else if (checks.authorTrusted === false) reason = "author not in trusted signer set";
  const valid = checks.signature === true && checks.adapterIntact !== false && checks.authorTrusted !== false;
  return { valid, reason, checks };
}

export function trustCard(signed) {
  return [
    "┌─ ADAPTER TRUST CARD ─────────────────────",
    `│ adapter : ${signed.adapter?.name}`,
    `│ sha256  : ${signed.adapter?.sha256?.slice(0, 27)}...`,
    `│ base    : ${signed.baseModel}`,
    `│ author  : ${signed.author?.slice(0, 20)}...`,
    `│ issued  : ${signed.issuedAt}`,
    `│ sig     : ${signed.signature?.slice(0, 20)}...`,
    "└──────────────────────────────────────────",
  ].join("\n");
}
