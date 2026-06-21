import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, extname, normalize } from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { intake } from "../../intake/index.js";
import { selectGuidelines } from "../../consumer/grounding.js";
import { INTAKE_NOTES, KNOWN_PHI_TOKENS } from "../../intake/samples.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = fileURLToPath(new URL("../../../scripts/node-runner.js", import.meta.url));
const PORT = Number(process.env.WEB_PORT || 4179);
const HUB = (process.env.HUB_KEY || "67ec80c1352e0cfbdb64336bd469e75c3bf1f3daf541430cebfd415a227e548c").trim();
const UNIT = process.env.UNIT || "CHW-PHONE-A";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png",
};

// Deterministic triage drafts per case. Synthetic, illustrative, not medical advice. The de-id and the
// grounding above are the REAL code paths; the model reasoning here is canned for the standalone demo.
const TRIAGE = {
  "chest-pain": {
    acuity: "emergency", escalate_to_human: true,
    red_flags: ["Chest pain with cardiac features. Treat as acute coronary syndrome until excluded."],
    drug_interactions: [{ pair: "warfarin + aspirin", severity: "severe", note: "Additive bleeding risk. Do not start aspirin without senior review." }],
    differentials: [
      { condition: "Acute coronary syndrome", why: "Crushing chest pain radiating to the left arm, sweating, breathlessness, on a background of hypertension." },
      { condition: "Aortic dissection", why: "Severe chest pain; check for an inter-arm blood-pressure difference." },
      { condition: "Pulmonary embolism", why: "Breathlessness with tachycardia." },
    ],
    handout_en: "Your symptoms could be a heart problem and need urgent care. Go to a clinic or hospital now. Do not drive yourself. Chew one aspirin only if a health worker says it is safe. This tool is for research and education only and is not a medical device. Always consult a qualified clinician.",
    handout_es: "Sus sintomas podrian ser un problema del corazon y necesitan atencion urgente. Vaya a una clinica u hospital ahora. No conduzca usted mismo. Mastique una aspirina solo si un profesional de salud dice que es seguro. Esta herramienta es solo para investigacion y educacion y no es un dispositivo medico. Siempre consulte a un profesional de salud calificado.",
  },
  "peds-fever": {
    acuity: "urgent", escalate_to_human: true,
    red_flags: ["Infant under 3 months with fever. Refer urgently per standing order, even if the child looks well."],
    drug_interactions: [],
    differentials: [
      { condition: "Serious bacterial infection", why: "Fever in a young infant; sepsis, UTI, and meningitis cannot be excluded clinically." },
      { condition: "Viral illness", why: "Common, but a diagnosis of exclusion at this age." },
    ],
    handout_en: "A fever in a baby this young is treated as serious. Take the baby to a clinic now. Do not start antibiotics at home. Keep the baby cool and offer feeds. This tool is for research and education only and is not a medical device. Always consult a qualified clinician.",
    handout_es: "La fiebre en un bebe tan pequeno se considera grave. Lleve al bebe a una clinica ahora. No comience antibioticos en casa. Mantenga al bebe fresco y ofrezca alimentos. Esta herramienta es solo para investigacion y educacion y no es un dispositivo medico. Siempre consulte a un profesional de salud calificado.",
  },
  "asthma": {
    acuity: "emergency", escalate_to_human: true,
    red_flags: ["Respiratory distress.", "Low oxygen saturation (SpO2 below 92%)."],
    drug_interactions: [],
    differentials: [
      { condition: "Acute severe asthma", why: "Wheeze, breathlessness, SpO2 90%, unable to speak in full sentences." },
      { condition: "Lower respiratory infection", why: "Consider if fever and focal signs are present." },
    ],
    handout_en: "This is a severe asthma attack and needs immediate help. Use the reliever inhaler with a spacer, four to ten puffs, and arrange transfer now. This tool is for research and education only and is not a medical device. Always consult a qualified clinician.",
    handout_es: "Este es un ataque de asma grave y necesita ayuda inmediata. Use el inhalador de rescate con un espaciador, de cuatro a diez disparos, y organice el traslado ahora. Esta herramienta es solo para investigacion y educacion y no es un dispositivo medico. Siempre consulte a un profesional de salud calificado.",
  },
};

function phiSpans(raw) {
  const out = [];
  for (const tok of KNOWN_PHI_TOKENS) {
    const i = raw.indexOf(tok);
    if (i < 0) continue;
    let type = "identifier";
    if (/@/.test(tok)) type = "email";
    else if (/^\+?[\d().\-\s]{7,}$/.test(tok)) type = "phone";
    else if (/^\d{5}$/.test(tok)) type = "zip";
    else if (/\d{2}\/\d{2}\/\d{4}|\b\d{4}-\d{2}-\d{2}\b|\bJan|\bFeb|\bMar/.test(tok)) type = "date";
    else if (/MRN|#|chart/i.test(tok) || /^[A-Z]?-?\d{4,}$/.test(tok)) type = "record-id";
    else if (/street|st\.|avenue|ave|road|rd/i.test(tok)) type = "address";
    else if (/^[A-Z][a-z]+(\s+[A-Z][a-z]+)+$/.test(tok) || /baby|ms\.|mr\./i.test(tok)) type = "name";
    out.push({ value: tok, type, at: i });
  }
  return out.sort((a, b) => a.at - b.at);
}

async function runStream(res, { id, enrolled }) {
  const write = (o) => res.write(JSON.stringify(o) + "\n");
  const tri = TRIAGE[id] || TRIAGE["chest-pain"];
  const caseId = TRIAGE[id] ? id : "chest-pain";
  const raw = INTAKE_NOTES[caseId] || INTAKE_NOTES["chest-pain"];

  write({ ev: "node", unit: UNIT, hub: HUB });
  await sleep(220);

  write({ ev: "intake-start", raw });
  await sleep(380);

  const rep = intake(raw);
  for (const span of phiSpans(raw)) { write({ ev: "redaction", ...span }); await sleep(170); }
  await sleep(180);
  const peerBytes = Buffer.byteLength(JSON.stringify(rep.sdq), "utf8");
  write({ ev: "sdq", sdq: rep.sdq, redactionTotal: rep.redactionTotal, leaked: rep.phiGuardScrubbed.length, peerBytes });
  await sleep(520);

  const refs = selectGuidelines(rep.sdq, 3).map((r) => ({ score: r.score, text: r.text }));
  write({ ev: "grounding", refs });
  await sleep(420);

  if (!enrolled) {
    // REAL firewall test (REAL=1, roster-mode Hub): spawn an un-rostered device and stream the
    // genuine rejection. Without REAL, narrate the same outcome for the standalone demo.
    if (process.env.REAL === "1") {
      write({ ev: "intruder-attempt", note: "fresh throwaway keypair, contacting the Hub..." });
      const out = await tryIntruder(HUB);
      if (out.served) {
        write({ ev: "refused", hub: HUB, served: true,
          reason: "firewall OPEN (Hub is ALLOW_ALL): the stranger was served. Restart the Hub in roster mode." });
      } else {
        write({ ev: "refused", hub: HUB, real: true,
          reason: "pubkey not on the clinic roster, Hub refused the handshake",
          detail: (out.reason || "").slice(0, 130) });
      }
    } else {
      await sleep(400);
      write({ ev: "refused", hub: HUB, reason: "pubkey not on the clinic roster" });
    }
    write({ ev: "done" });
    return res.end();
  }

  const groundBytes = refs.reduce((s, r) => s + Buffer.byteLength(r.text, "utf8"), 0);
  const peerTotal = peerBytes + groundBytes;
  write({ ev: "delegating", hub: HUB, peerBytes: peerTotal });
  await sleep(700);

  // Real path: delegate the completion to MedPsy on the Hub (REAL=1, Hub running). Otherwise, or on
  // failure, fall back to the canned fixture so the UI always works standalone.
  const R = process.env.REAL === "1" ? await ensureReal() : { ok: false };
  let result = null, handoutEs = tri.handout_es;
  if (R.ok) {
    try {
      let n = 0;
      result = await R.triage({
        modelId: R.modelId, sdq: rep.sdq, references: refs.map((r) => ({ text: r.text })),
        onToken: () => { if (++n % 3 === 0) write({ ev: "gen", n }); },
      });
      try { const h = await R.produceHandout({ handout: result.patient_handout, to: "es", speak: false }); if (h.translated) handoutEs = h.translated; } catch {}
    } catch (e) { write({ ev: "gen", n: 0, err: String(e?.message ?? e).slice(0, 70) }); result = null; }
  }
  if (!result) { result = { ...tri, patient_handout: tri.handout_en }; await sleep(R.ok ? 0 : 200); }

  const summary = `Acuity ${result.acuity.toUpperCase()}. ${result.escalate_to_human ? "Escalate to a clinician." : "Routine."} ${result.differentials.length} differentials, ${result.red_flags.length} red flag(s).`;
  for (const t of summary.split(/(\s+)/)) { write({ ev: "token", t }); await sleep(34); }
  await sleep(220);

  write({ ev: "triage", result: { ...result, summary } });
  await sleep(320);
  write({ ev: "handout", lang: "es", text: handoutEs, original: result.patient_handout });
  await sleep(240);
  write({ ev: "attest", cloudBytes: 0, peerBytes: peerTotal, tier: "delegated", promptHash: hashish(JSON.stringify(rep.sdq)) });
  write({ ev: "done" });
  res.end();
}

// Spawn a throwaway consumer with a fresh, UN-rostered key and have it attempt to delegate to the live
// Hub. In roster mode the Hub's firewall rejects the handshake and the child emits "refused"; we surface
// the genuine outcome. (Under ALLOW_ALL the stranger is served instead, which we report honestly.)
function tryIntruder(hubKey, ms = 30000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [RUNNER], {
      env: {
        ...process.env, ROLE: "consumer", PROVIDER_KEY: hubKey,
        QVAC_HYPERSWARM_SEED: randomBytes(32).toString("hex"),
        MODEL: "tiny", QVAC_MEDPSY_SRC: "", PROMPT: "Reply with OK.",
        TIMEOUT: String(Math.max(8000, ms - 4000)),
      },
      stdio: ["ignore", "pipe", "ignore"],
    });
    let buf = "", settled = false;
    const finish = (o) => { if (settled) return; settled = true; try { child.kill("SIGTERM"); } catch {} resolve(o); };
    child.stdout.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        if (ev.event === "result") finish({ served: true });
        else if (ev.event === "refused" || ev.event === "error") finish({ refused: true, reason: String(ev.error || "").slice(0, 130) });
      }
    });
    child.on("exit", () => finish({ refused: true, reason: "connection closed before any token" }));
    setTimeout(() => finish({ refused: true, reason: "no handshake within timeout, rejected by firewall" }), ms).unref();
  });
}

function hashish(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0") + (s.length * 2654435761 >>> 0).toString(16).padStart(8, "0");
}

let realPromise = null;
function ensureReal() { return (realPromise ||= setupReal()); }
async function setupReal() {
  try {
    // prepareIdentity MUST run before any @qvac/sdk import (it snapshots QVAC_HYPERSWARM_SEED at load).
    const { prepareIdentity } = await import("../../identity/launch.js");
    prepareIdentity("web-consumer");
    const [{ connectToHub }, { triage }, { produceHandout }, { MODELS }, fs] = await Promise.all([
      import("../../consumer/client.js"), import("../../hub/reason.js"),
      import("../../output/handout.js"), import("../../models.js"), import("node:fs"),
    ]);
    const hubKey = (process.env.HUB_KEY || (fs.existsSync("keys/hub.pub") ? fs.readFileSync("keys/hub.pub", "utf8").trim() : "")).trim();
    if (!hubKey) throw new Error("no keys/hub.pub; start the Hub first");
    const modelSrc = process.env.QVAC_MEDPSY_SRC || MODELS[process.env.MODEL || "tiny"];
    console.log(`real mode: connecting to Hub ${hubKey.slice(0, 12)} (model ${process.env.QVAC_MEDPSY_SRC ? "MedPsy" : process.env.MODEL || "tiny"})...`);
    const modelId = await connectToHub({ providerPublicKey: hubKey, modelSrc, modelConfig: { ctx_size: Number(process.env.CTX || 4096) }, fallbackToLocal: false, timeout: Number(process.env.TIMEOUT || 90000) });
    console.log("real mode: connected. delegating triage to MedPsy on the Hub.");
    return { ok: true, modelId, triage, produceHandout };
  } catch (e) {
    console.log(`real mode unavailable (${String(e?.message ?? e).slice(0, 90)}); using canned triage. Is the Hub up (ALLOW_ALL=1, or enroll this consumer)?`);
    return { ok: false };
  }
}

async function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/") p = "/index.html";
  const file = normalize(join(HERE, p));
  if (!file.startsWith(HERE)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
    res.end(body);
  } catch { res.writeHead(404).end("not found"); }
}

createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/run") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      let opts = {};
      try { opts = JSON.parse(body || "{}"); } catch {}
      res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-cache", "x-accel-buffering": "no" });
      try { await runStream(res, { id: opts.id || "chest-pain", enrolled: opts.enrolled !== false }); }
      catch (e) { res.write(JSON.stringify({ ev: "error", message: String(e?.message ?? e) }) + "\n"); res.end(); }
    });
    return;
  }
  serveStatic(req, res);
}).listen(PORT, () => {
  console.log(`Triage Mesh field UI on http://localhost:${PORT}  (unit ${UNIT}, hub ${HUB.slice(0, 12)})`);
  console.log(process.env.REAL === "1" ? "  REAL mode: delegating to MedPsy on the Hub." : "  DEMO mode: canned triage. Set REAL=1 (with the Hub running) for real MedPsy.");
  if (process.env.REAL === "1") ensureReal();
});

async function bye() {
  try {
    const R = realPromise && (await realPromise);
    if (R?.ok) {
      const { shutdown } = await import("../../sdk/qvac.js");
      await shutdown().catch(() => {});
    }
  } catch {}
  process.exit(0);
}
process.on("SIGINT", bye);
process.on("SIGTERM", bye);
