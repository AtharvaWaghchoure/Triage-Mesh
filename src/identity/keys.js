import * as ed from "@noble/ed25519";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const KEY_DIR = "keys";

const toHex = (u8) => Buffer.from(u8).toString("hex");
const fromHex = (hex) => Uint8Array.from(Buffer.from(hex, "hex"));

export async function generateKeyPair() {
  const priv = ed.utils.randomPrivateKey();
  const pub = await ed.getPublicKeyAsync(priv);
  return { privateKey: toHex(priv), publicKey: toHex(pub) };
}

export async function loadOrCreate(name, dir = KEY_DIR) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const kp = { name, ...(await generateKeyPair()), createdAt: new Date().toISOString() };
  writeFileSync(file, JSON.stringify(kp, null, 2));
  return kp;
}

export async function sign(privateKeyHex, messageBytes) {
  return toHex(await ed.signAsync(messageBytes, fromHex(privateKeyHex)));
}

export async function verify(publicKeyHex, signatureHex, messageBytes) {
  try {
    return await ed.verifyAsync(fromHex(signatureHex), messageBytes, fromHex(publicKeyHex));
  } catch {
    return false;
  }
}

export { toHex, fromHex };
