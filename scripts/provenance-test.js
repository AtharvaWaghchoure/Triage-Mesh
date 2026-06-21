import { writeFileSync, appendFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { generateKeyPair } from "../src/identity/keys.js";
import { createManifest, signManifest, verifyManifest, trustCard } from "../src/provenance/manifest.js";

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log(`    ${m}`); } else console.log(`    ${m}`); };

const dir = mkdtempSync(join(tmpdir(), "qvac-prov-"));
const adapterPath = join(dir, "clinic-formulary.lora.gguf");
writeFileSync(adapterPath, Buffer.from("FAKE-LORA-ADAPTER-WEIGHTS-v1-synthetic-demo"));

const specialist = await generateKeyPair();
const stranger = await generateKeyPair();
const ISSUED = "2026-06-18T00:00:00.000Z";

const manifest = createManifest({ adapterPath, baseModel: "MedPsy-4B", author: specialist.publicKey, issuedAt: ISSUED, notes: "Clinic formulary v1" });
const signed = await signManifest(manifest, specialist.privateKey);
console.log(trustCard(signed) + "\n");

{
  const r = await verifyManifest(signed, { adapterPath, trustedKeys: [specialist.publicKey] });
  ok(r.valid && r.reason === "ok", `genuine adapter VERIFIES (${r.reason})`);
}
{
  appendFileSync(adapterPath, Buffer.from("..malicious-payload"));
  const r = await verifyManifest(signed, { adapterPath, trustedKeys: [specialist.publicKey] });
  ok(!r.valid && r.reason === "adapter tampered (hash mismatch)", `tampered adapter REFUSED (${r.reason})`);
}
{
  const r = await verifyManifest(signed, { trustedKeys: [stranger.publicKey] });
  ok(!r.valid && r.reason === "author not in trusted signer set", `untrusted signer REFUSED (${r.reason})`);
}
{
  const forged = { ...manifest, author: specialist.publicKey };
  const badlySigned = await signManifest(forged, stranger.privateKey);
  const r = await verifyManifest(badlySigned, { trustedKeys: [specialist.publicKey] });
  ok(!r.valid && r.reason === "bad signature", `forged signature REFUSED (${r.reason})`);
}
{
  const altered = { ...signed, baseModel: "SomeOtherModel-70B" };
  const r = await verifyManifest(altered, { trustedKeys: [specialist.publicKey] });
  ok(!r.valid && r.reason === "bad signature", `altered metadata REFUSED (${r.reason})`);
}

console.log(fails === 0 ? "\n provenance: genuine verifies; tamper / untrusted / forgery / metadata-edit all refused" : `\n ${fails} failure(s)`);
process.exit(fails === 0 ? 0 : 1);
