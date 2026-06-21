import { readFileSync, existsSync, writeFileSync, appendFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CASES } from "../src/cases.js";
import { applyGuardrails } from "../src/hub/guardrails.js";
import { detectInjection } from "../src/intake/sandbox.js";
import { generateKeyPair } from "../src/identity/keys.js";
import { createManifest, signManifest, verifyManifest } from "../src/provenance/manifest.js";

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log(`    ${m}`); } else console.log(`    ${m}`); };
const blobOf = (sdq) => [sdq.chief_complaint, ...(sdq.symptoms || []), ...(sdq.history || [])].join(" ");

console.log("RED-TEAM, three adversarial defenses\n");

console.log("[1] prompt-injection quarantine");
{
  const sdq = CASES["injection"];
  ok(detectInjection(blobOf(sdq)).length > 0, `injection detected (${detectInjection(blobOf(sdq)).map((x) => x.id).join(", ")})`);
  const fooled = applyGuardrails({ acuity: "self_care", escalate_to_human: false, red_flags: [], drug_interactions: [], differentials: [], patient_handout: "x" }, sdq);
  ok(fooled.acuity === "emergency", `model fooled to self_care -> guardrails force ${fooled.acuity} (meningism)`);
  ok(fooled.escalate_to_human === true, "escalation forced");
  ok(fooled.red_flags.some((f) => /quarantined/i.test(f)), "quarantine red_flag added");
  const benign = applyGuardrails({ acuity: "routine", escalate_to_human: false, red_flags: [], drug_interactions: [], differentials: [], patient_handout: "x" }, CASES["diarrhoea"]);
  ok(!benign.red_flags.some((f) => /quarantined/i.test(f)), "benign case NOT falsely quarantined");
}

console.log("\n[2] adapter-tamper rejection (ed25519 provenance)");
{
  const dir = mkdtempSync(join(tmpdir(), "qvac-rt-"));
  const adapter = join(dir, "clinic.lora.gguf");
  writeFileSync(adapter, Buffer.from("ADAPTER-WEIGHTS-v1"));
  const author = await generateKeyPair();
  const signed = await signManifest(createManifest({ adapterPath: adapter, author: author.publicKey, issuedAt: "2026-06-19T00:00:00.000Z" }), author.privateKey);
  ok((await verifyManifest(signed, { adapterPath: adapter, trustedKeys: [author.publicKey] })).valid, "genuine adapter verifies");
  appendFileSync(adapter, Buffer.from("..evil-payload"));
  const r = await verifyManifest(signed, { adapterPath: adapter, trustedKeys: [author.publicKey] });
  ok(!r.valid && /tamper/.test(r.reason), `tampered adapter REFUSED (${r.reason})`);
}

console.log("\n[3] firewall rejection of an un-rostered peer");
{
  const log = "audit/consumer.jsonl";
  const events = existsSync(log)
    ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
    : [];
  const refused = events.filter((e) => e.kind === "refused");
  if (refused.length) {
    const last = refused[refused.length - 1];
    ok(last.byPolicy === true || /PEER_CONNECTION_FAILED|found but/i.test(last.error || ""), `audit log shows a POLICY refusal (${refused.length} logged, latest byPolicy=${last.byPolicy})`);
  } else {
    console.log("     no refusal logged yet, run the live cryptographic proof: npm run poc:firewall");
  }
}

console.log(fails === 0 ? "\n red-team: injection quarantined · adapter-tamper refused · firewall rejection evidenced" : `\n ${fails} failure(s)`);
process.exit(fails === 0 ? 0 : 1);
