# Triage Mesh, Build Plan

A small-group medical triage system: one device (the Hub) runs MedPsy-4B; patient and health-worker
phones delegate to it over end-to-end-encrypted P2P behind a public-key allow-list, and no PHI leaves the
trusted devices (asserted by a byte counter). When the cloud, the grid, or the Hub fails in turn, it
degrades rather than stops, and a device that is not on the roster is refused at the handshake.

Track: Our Psy models (the hackathon allows one track per submission). The track's own examples include
"clinical decision support aids for professionals (research/education use only)" and "RAG over health
records / symptom checkers / patient-education tools", which is what this is. The track is
hardware-agnostic, so a laptop Hub is allowed. Built against the `@qvac/sdk` docs
(`https://docs.qvac.tether.io`) and the MedPsy model family.

Companion docs: [`ARCHITECTURE.md`](./ARCHITECTURE.md) (system design),
[`DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) (demo beats, baselines, red-team, eval, capture).

---

## 0. Hackathon context & timeline

- Event: QVAC Hackathon I, "Unleash Edge AI", organized by the QVAC team at Tether
  (`https://dorahacks.io/hackathon/qvac-unleach-edge-ai-i`).
- Deadline: June 21, 2026, 23:59. An earlier snapshot also mentioned a 3-day build event June 19-21 and an
  Early Bird bonus for submissions before June 17; confirm the live deadline and whether Early Bird still
  applies.
- Mandate: a real app that uses the QVAC SDK for all AI inference and RAG, running entirely on consumer
  hardware with no cloud dependency.

### Tracks (one per submission, `isMultiTracksAllowed: false`)
| Track | Constraint | Our fit |
|-------|-----------|---------|
| General Purpose | dedicated HW <=32 GB | possible (laptop Hub) |
| Tinkerer | SBC <=4 GB | no |
| Mobile | retail phones/tablets only (Android/iOS) | needs a tablet Hub, not a laptop |
| Our Psy models | any form factor; meaningful local QVAC-model use | our pick |

The most-capacity-device rule: if multiple devices run inference, the most capable one sets the hardware
class. The Hub runs MedPsy-4B, so the Hub decides; since Psy is hardware-agnostic, a laptop Hub is allowed
with no reclassification (Mobile would force a retail tablet Hub). We chose Psy over Mobile because it
de-risks the Hub hardware, the track examples match this product, and it maxes the Model Usage criterion at
the same prize ceiling.

### Prizes (USDT per team)
Global: 1st 5,000, 2nd 3,500, 3rd 2,000. Each track: 1st 1,500, Honor 800. Track wins are separate from the
global podium; you can win a track without reaching the global podium.

### Mandatory requirements
- QVAC SDK for all AI inference and RAG; follow one track's hardware constraints.
- Fully open-source (MIT or Apache-2.0), a reproducible README, and a hardware setup doc.
- A full evidence bundle (logs, demo video, hardware proof) for a 3-stage verification.
- Mismatched performance numbers are the most common self-inflicted disqualification: use one run for one
  set of numbers.

### Judging criteria and how Triage Mesh scores
| Criterion | Our play |
|-----------|---------|
| Innovation (novel edge/P2P AI) | a cryptographic-firewall medical mesh |
| Capabilities (multi-agent orchestration + tool calling) | Hub-consumer delegation + concurrent fan-out + schema-constrained structured output (safety stays deterministic, see ARCHITECTURE §5.1) |
| Artifact Quality (log/resource/demo consistency) | one-run JSONL audit + `profiler` exports |
| Performance (P2P load distribution, constrained devices, speed/reliability) | delegated fan-out + `fallbackToLocal` |
| Complexity & UX | dashboard, multilingual TTS handout, tier lights |
| Model Usage & Coverage (creative use of Psy models) | MedPsy-4B + 1.7B + clinic LoRA + RAG |

### Build-in-Public
Sharing progress (X posts, videos, Discord/Keet) is a 3x points multiplier, plus a social-engagement bonus
and community voting.

### Workstreams
Five workstreams run in parallel; the critical path is W1+W2 (the headline must work by the end of Day 1).
| WS | Owner area | Deliverable |
|----|-----------|-------------|
| W1 | Hub (provider) | MedPsy-4B + RAG + LoRA behind the firewall allow-list |
| W2 | Consumer (phone) | thin delegate client + `fallbackToLocal` + local intake |
| W3 | Intake (multimodal) | on-device OCR + diarized STT -> structured de-identified case |
| W4 | Personalization/Provenance | clinic-formulary LoRA + signed adapter trust card |
| W5 | Demo/Eval/Artifacts | dashboard, eval harness, audit log, video capture |

---

## 1. The product

A trusted small-group medical mesh for places where the cloud is absent, banned, or a liability: rural
clinics, refugee camps, disaster shelters, ships, prisons. One tablet or laptop (the Hub) loads MedPsy-4B
and runs `startQVACProvider` with a public-key allow-list (the clinic roster). Patient and health-worker
phones (Consumers) run a thin client that delegates inference to the Hub over E2E P2P, so they get the
model's medical reasoning without holding the model or sending raw patient data anywhere.

The pipeline: on the phone, OCR a paper lab report or med label and/or transcribe a short consult; a local
pass de-identifies and structures it; only the structured, de-identified query crosses the E2E link; on the
Hub, MedPsy-4B, grounded in the clinic's guideline corpus, returns structured output (differentials,
drug-interaction flags, triage acuity, escalate-to-human, and a plain-language handout); the handout is
translated and read aloud on the phone for low-literacy patients. A small on-device LoRA personalizes
MedPsy to the clinic formulary; only the few-MB adapter (never patient data) travels P2P, with a signed
provenance card.

Why this design fits the brief:

1. It uses the P2P delegated-inference + public-key-firewall primitive at depth, with fan-out past the 1-to-1
   ceiling, which off-the-shelf stacks (Ollama, llama.cpp, MLC) do not provide.
2. It runs a first-party Tether model: MedPsy-4B reportedly beats MedGemma-27B (70.54 vs 69.95) at about 7x
   smaller and 3.2x fewer tokens, and produces structured output rather than chat.
3. The demo is short and adversarial, verifiable by eye: pull the cable and answers keep flowing with 0
   cloud bytes; an untrusted phone is refused at the handshake; a poisoned label is quarantined; the Hub
   dies and the phone falls back locally.
4. It speaks to all three judge groups: the model (Tether Data), the P2P/firewall transport (Holepunch),
   and on-device with no cloud (Ardoino).

Comparison: generic QVAC P2P CLIs do fan-out but have no medical or firewall angle; OfflineDoctor/OpenMed
are single-device; LinguaLinked is model sharding; Meshtastic/Bridgefy are offline messaging with no
inference. Trusted small-group medical delegation whose differentiator is a demonstrated cryptographic
allow-list rejection (proving zero-PHI-egress and trusted-group at once) is the gap this fills.

---

## 2. SDK and model inventory

Package `@qvac/sdk` (JS/TS). The components run on Bare; off-Bare runtimes spawn a Bare worker. One RPC
client and one Bare worker per app, so each mesh node is one process.

### Models
| Role | Model | Notes |
|------|-------|-------|
| Hub reasoning | `qvac/MedPsy-4B-GGUF` | Q4_K_M ~2.6 GB; text-only English; medical |
| Local fallback | `qvac/MedPsy-1.7B-GGUF` | Q4_K_M ~1.2 GB; resident on phones |
| Embeddings (RAG) | `GTE_LARGE_FP16` | 1024-dim; clinic-guideline corpus |
| STT diarization | `PARAKEET_SORTFORMER_4SPK_V2_1_Q8_0` | speaker labels + timestamps |
| STT transcription | `PARAKEET_TDT_0_6B_V3_Q8_0` (multilingual) / `PARAKEET_CTC_0_6B_Q8_0` (EN stream) | per-segment |
| OCR | `OCR_LATIN_RECOGNIZER_1` (+ `detector_craft.onnx`) | ONNX 2-stage; lab report / label |
| Translation | `translate()` (NMT or LLM) | multilingual handout |
| TTS | `textToSpeech()` / `textToSpeechStream()` | spoken handout |
| Dev/fallback LLM | `LLAMA_3_2_1B_INST_Q4_0` | smoke tests / non-medical stand-in only |
| Fine-tune base | `qvac/fabric-llm-finetune` | Fabric LoRA workflow |

MedPsy is not a bundled SDK constant; load the GGUF from `qvac/MedPsy-4B-GGUF` (or resolve via
`modelRegistrySearch`). Pre-pull everything before a demo.

### API surface used
- Inference: `loadModel({modelSrc, modelConfig:{ctx_size, lora, tools}, onProgress})` ->
  `completion({modelId, history, stream, tools, captureThinking, kvCache})` -> `CompletionRun`, then
  `unloadModel`, `close`.
- P2P provider: `startQVACProvider({firewall:{mode:'allow', publicKeys:[hex]}})` -> `{publicKey, success}`,
  `stopQVACProvider`, `heartbeat()`.
- P2P consumer: `loadModel({delegate:{providerPublicKey, timeout, fallbackToLocal, forceNewConnection}})`.
- RAG: `embed`, `ragChunk`, `ragIngest`, `ragSearch`, `ragSaveEmbeddings`, `ragReindex`, `ragListWorkspaces`.
- Intake: `transcribe` / `transcribeStream` (events `text|segment|vad|endOfTurn`), `ocr`, `translate`,
  `textToSpeech`.
- Personalization: `finetune({trainDatasetDir, assistantLossOnly, loraModules, numberOfEpochs,
  learningRate, checkpointSaveDir, outputParametersDir, validation})` -> `FinetuneHandle`; load via
  `modelConfig.lora`.
- Ops: `downloadAsset`, `getModelInfo`, `modelRegistry{List,Search,GetModel}`, `cancel`, `deleteCache`,
  `suspend/resume/state`, `profiler.exportJSON()`, `loggingStream`.
- Config: `qvac.config.js` `swarmRelays` (LAN/NAT safety net; off by default).

Gaps designed around: (a) no native logprobs, so no confidence cascade (that is a separate idea);
delegate-by-default. (b) No documented signing utility, so adapter provenance is signed at the app layer
(ed25519 via `@noble/ed25519`) over a manifest. (c) RAG has no built-in citation flag, so we track chunk
source IDs ourselves and mark retrieved/OCR'd text non-authoritative in the prompt. See ARCHITECTURE.md.

---

## 3. System architecture

```
          ┌─────────────────────────── CLINIC HUB (tablet/laptop, on roster) ──────────┐
          │  MedPsy-4B  +  clinic-formulary LoRA (modelConfig.lora)                     │
          │  RAG workspace: WHO/national guidelines + formulary + drug-interaction tbl  │
          │  startQVACProvider({ firewall:{ mode:'allow', publicKeys:[roster] } })      │
          └───────^───────────────^───────────────^───────────────────────┬────────────┘
   E2E Noise /     │               │               │   (adapter + signed   │  refused at
   Hyperswarm DHT  │ structured    │ structured    │    provenance card,   │  handshake
   (LAN, 0 cloud)  │ de-id query   │ de-id query   │    never data)        │  (not on roster)
          ┌────────┴───┐   ┌───────┴────┐   ┌───────┴────┐          ┌───────┴──────────┐
          │ Phone A    │   │ Phone B    │   │ Phone C    │          │  UNTRUSTED PHONE │
          │ on roster  │   │ on roster  │   │ on roster  │          │  not on roster   │
          │ intake +   │   │ intake +   │   │ intake +   │          │  refused,        │
          │ de-id +    │   │ delegate + │   │ delegate + │          │  0 bytes served  │
          │ delegate   │   │ fallback   │   │ fallback   │          └──────────────────┘
          └────────────┘   └────────────┘   └────────────┘
          Resident MedPsy-1.7B on each phone = fallbackToLocal when the Hub dies
```

Raw audio, images, and identifiers never leave the phone. The structured, de-identified query is the only
payload that crosses, E2E-encrypted, on the LAN, with 0 bytes to any cloud. Full data flow and trust model:
[`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## 4. Feature scope (tiered)

Tier 1, must ship (the spine; the demo fails without these):
- Hub: MedPsy-4B via `startQVACProvider` + the public-key allow-list.
- 3 or more consumers delegating real `completion` streams over real LAN P2P.
- Firewall rejection of an un-rostered pubkey.
- `fallbackToLocal` to MedPsy-1.7B on at least one phone when the Hub dies.
- A live byte counter (0 to cloud) and a JSONL audit log from one run.
- Structured triage output (differentials, red-flag/drug-interaction, escalate-to-human).
- Apache-2.0, REMOTE_APIS.md, a disclaimer, a reproducible README, and a demo video.

Tier 2, should ship:
- On-device OCR of a med label or lab report into structured fields (W3).
- RAG grounding over a clinic-guideline corpus with tracked source citations (W1).
- A prompt-injection sandbox: OCR'd or retrieved text is non-authoritative, so a poisoned label cannot
  trigger a tool or override policy (W3).
- A pre-baked clinic-formulary LoRA with a wrong-to-right delta on a held-out question (W4).
- An eval harness: base vs +LoRA vs +RAG on a synthetic clinical set (W5).

Tier 3, stretch (after Tier 1+2):
- Diarized STT intake of a short consult (Sortformer then Parakeet) (W3).
- Translation and TTS of the handout, multilingual and low-literacy (W3).
- A signed adapter provenance card (ed25519 manifest, optionally a QR) (W4).
- Key enrollment and revocation.
- A conservative policy on local fallback (raise the red-flag threshold).

Not building (scope traps): confidence-cascade routing (a separate idea), cross-internet `swarmRelays`
delegation (the demo is same-room LAN), live on-stage LoRA training (pre-bake instead), multi-domain
adapter merging, anything wallet/mainnet, and any real PHI in training (synthetic/de-identified only, a
hard rule).

---

## 5. Repo layout

```
triage-mesh/
  package.json, qvac.config.js, LICENSE (Apache-2.0)
  REMOTE_APIS.md, DISCLAIMER.md, README.md
  BUILD_PLAN.md, ARCHITECTURE.md, DEMO_SCRIPT.md
  src/
    sdk/qvac.js            init/close, single Bare worker, registry helpers
    identity/keys.js       transport keypairs + ed25519 app-signing keys
    identity/roster.js     clinic allow-list: add/remove/persist
    identity/launch.js     per-role seed + isolation; runs before any SDK import
    hub/provider.js        loadModel(MedPsy + lora) + startQVACProvider({firewall})
    hub/reason.js          grounded prompt -> completion -> structured triage
    hub/schema.js          triage JSON schema (responseFormat)
    hub/guardrails.js      red-flag rules, drug-interaction check, disclaimer
    consumer/client.js     loadModel({delegate, fallbackToLocal}) + heartbeat
    consumer/grounding.js  local IDF grounding (ragSearch does not delegate)
    intake/                OCR, STT, de-identify, SDQ builder, injection sandbox
    output/                translate + TTS handout
    privacy/bytecounter.js cloud-egress monitor; assert cloudBytes === 0
    privacy/audit.js       JSONL: load/unload, prompt-hash, tokens, bytes, tier
    provenance/manifest.js ed25519 sign/verify of the adapter manifest
    personalization/       synthetic clinic-formulary dataset
    eval/                  gold cases + scorer
    ui/dashboard.js        tier lights, cloud-byte counter, roster, reject banner
  scripts/                 smoke, firewall-poc, tests, eval, redteam, pull-models,
                           train, verify-real, demo-capture, fanout
  demo/artifacts/          proofs, eval table, per-beat snapshots (from one run)
```

---

## 6. Day-by-day sprint (critical path noted)

Day 1, Jun 17, de-risk the headline and scaffold:
- [W1+W2 critical] Firewall-rejection PoC: a provider with `publicKeys:[keyA]`; consumer `keyA` completes,
  consumer `keyB` is refused at the handshake with 0 tokens / 0 bytes.
- [W1+W2] SDK smoke test (the quickstart model, streamed events, TTFT/TPS into the audit log).
- [W1] Resolve MedPsy `modelSrc`; download MedPsy-4B/1.7B, GTE, Parakeet, OCR; load MedPsy-4B and get a real
  completion.
- [W3] OCR a med-label photo to text (the easiest intake path).
- [W5] Scaffold `audit.js`, `bytecounter.js`, the repo skeleton, and the LICENSE/README stubs.
- [W4] Build the synthetic clinic-formulary dataset and a `finetune()` smoke run.

Day 2, Jun 18, delegation happy path, reasoning, resilience:
- [W1+W2 critical] 3 consumers to 1 Hub streaming MedPsy-4B over real LAN; `fallbackToLocal` proven by
  killing the Hub (the phone answers on MedPsy-1.7B, stamped LOCAL, unverified).
- [W1] `hub/reason.js` and `hub/schema.js`: grounded structured triage; validate.
- [W1] `hub/guardrails.js`: red-flag rules, drug-interaction lookup, disclaimer.
- [W3] de-identification: produce the structured query that is the only thing that crosses; wire the
  injection sandbox.
- [W4] Finish the clinic-formulary LoRA; verify it loads via `modelConfig.lora`.

Day 3, Jun 19, privacy proofs, intake depth, eval, provenance:
- [W5 critical] Cloud-byte counter on a live view; cable-pull sequencing (pre-warm sockets, pull the WAN,
  LAN sockets survive, cloud stays 0); a complete audit log from one run.
- [W3] Diarized STT intake; translation and TTS of the handout.
- [W4] Signed adapter card and consumer-side verify; an adapter-tamper red-team (bad signature is rejected).
- [W5] The eval harness (base vs +LoRA vs +RAG) and the automated red-team.

Day 4, Jun 20, demo UX, record, write-up:
- [W5 critical] Dashboard: tier lights (DELEGATED/LOCAL/REFUSED), the cloud-byte counter, the roster, and a
  refused-peer banner.
- [W5] Rehearse and record the demo video from one clean run (same run, all numbers). Capture screenshots
  and the final audit JSONL from that run.
- [all] README, REMOTE_APIS.md, DISCLAIMER.md, LICENSE, eval table.

Day 5, Jun 21, buffer and submit:
- Freeze features. Re-run the demo once. Submit with margin.

---

## 7. Risk register

| # | Risk | Mitigation | Owner |
|---|------|-----------|-------|
| 1 | MedPsy is not a bundled SDK constant (confirmed in 0.13.3; MedGemma is) | resolve via `modelRegistrySearch` or `QVAC_MEDPSY_SRC=<gguf>` (see `src/models.js`, `docs/SDK_NOTES.md`) | W1 |
| 2 | Offline DHT bootstrap for LAN-only or new-join | pre-warm and keep sockets open before the cable-pull; sequence the untrusted-join before the full WAN cut, or run a local bootstrap | W2/W5 |
| 3 | Firewall rejection not cleanly catchable | prove it in the Day-1 PoC; capture the exact error surface and assert 0 tokens | W1/W2 |
| 4 | `fallbackToLocal` latency (cold DHT) | `timeout:60000+`; keep MedPsy-1.7B resident for instant fallback; `heartbeat()` for fast death detection | W2 |
| 5 | Hardware RAM | Hub >=8 GB (MedPsy-4B 2.6 GB + RAG + headroom); phone fallback ~1.3 GB | W1/W2 |
| 6 | On-device fine-tune slow or unstable | pre-bake the adapter (never live); cap epochs/samples; use a validation set | W4 |
| 7 | No native logprobs | no confidence cascade; delegate-by-default | W1 |
| 8 | No SDK signing utility | app-layer ed25519 over the adapter manifest, independent of transport keys | W4 |
| 9 | Multimodal intake flaky on stage | intake is Tier 2/3; OCR-of-label is the stable core; pre-can STT/translation if shaky | W3 |
| 10 | Mismatched performance numbers | one run, one set of numbers across video/screenshots/JSONL | W5 |

---

## 8. Open questions / validations
1. Exact MedPsy registry entry name (resolved: load via registry/GGUF; still confirm the entry name).
2. Confirm the live deadline and whether the Early Bird bonus still applies.
3. RAM and throughput for MedPsy-4B on the chosen Hub.
4. Does the firewall handshake rejection raise a distinguishable, catchable error on the consumer?
5. Real phones (Expo) vs laptops as consumers (recommend at least one real phone plus laptops).
6. What the 3-stage verification requires exactly.

## 9. Submission checklist
- [ ] Public repo, fully open-source (MIT/Apache-2.0), code and any weights.
- [ ] QVAC SDK used for all inference and RAG (no other inference path).
- [ ] Demo video from one clean run; all numbers match the repo.
- [ ] Evidence bundle for the 3-stage verification: run logs, demo video, hardware proof (photos of the
      actual Hub and phones).
- [ ] Hardware setup doc (which device is the Hub, RAM, LAN topology).
- [ ] REMOTE_APIS.md attesting zero remote inference and the cloud-byte=0 proof.
- [ ] DISCLAIMER.md (research/education, not a medical device) and an in-app banner.
- [ ] Reproducible README (install, pull models, run Hub, run consumers, demo).
- [ ] Eval table: base vs +LoRA vs +RAG, with the held-out set and seeds.
- [ ] audit.jsonl and a profiler export from the recorded run.
- [ ] Synthetic-data attestation (no real PHI anywhere).
- [ ] Build-in-Public posts linked in the submission (the 3x multiplier).

## 10. References
- QVAC docs: `https://docs.qvac.tether.io`; GitHub: `https://github.com/tetherto/qvac`
- MedPsy: `https://huggingface.co/qvac`; blog `https://huggingface.co/blog/qvac/medpsy`
- Tether launch: `https://tether.io/news/`
