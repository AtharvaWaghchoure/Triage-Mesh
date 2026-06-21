# Triage Mesh

A small-group medical triage system for places without reliable cloud access: rural clinics, refugee
camps, disaster shelters, ships. One device (the Hub) runs MedPsy-4B; patient and health-worker phones
delegate inference to it over end-to-end-encrypted peer-to-peer, behind a public-key allow-list. No PHI
leaves the trusted devices, only a de-identified structured query crosses the wire, and a byte counter
asserts zero cloud egress. Pull the network cable and it keeps working on the LAN; an un-rostered phone
is refused at the handshake.

QVAC Hackathon I ("Unleash Edge AI"), track "Our Psy models". Built on
[`@qvac/sdk`](https://docs.qvac.tether.io). Research/education only, not a medical device (see
[`DISCLAIMER.md`](./DISCLAIMER.md)).

Other docs: [`BUILD_PLAN.md`](./BUILD_PLAN.md), [`ARCHITECTURE.md`](./ARCHITECTURE.md),
[`DEMO_SCRIPT.md`](./DEMO_SCRIPT.md). Zero-remote-inference attestation: [`REMOTE_APIS.md`](./REMOTE_APIS.md).

---

## Status

The full no-model test suite passes on `@qvac/sdk@0.13.3` (Node v26): `poc:firewall`, `test:triage`,
`test:rag`, `test:intake`, `test:ocr` (Part A), `test:stt` (Part A), `test:handout` (Part A),
`test:provenance`, `redteam`, `eval:selftest`. SDK ground-truth is in [`docs/SDK_NOTES.md`](./docs/SDK_NOTES.md).

Firewall and delegation. `npm run poc:firewall` serves a rostered consumer via delegated inference and
refuses an un-rostered consumer at the transport layer (ECONNRESET), zero tokens served. The live mesh
(`npm run hub` + `npm run consumer`) runs structured triage over real P2P: the thin consumer grounds
locally and delegates only the completion; the Hub streams schema-constrained JSON back across the firewall.

Concurrent fan-out. `npm run fanout` fires N consumers at one Hub at once; all are served, zero cloud
bytes each (proof: `demo/artifacts/fanout-proof.txt`). The transport fans out concurrently; inference is
queued through the single model, so generation is serial but every consumer gets a correct answer.

Reasoning. Schema-constrained triage JSON plus deterministic guardrails: red-flag rules raise acuity and
force escalation, drug-interaction checks, a disclaimer. Safety is deterministic by design and kept out
of the model, so a jailbroken model cannot lower acuity (see [`ARCHITECTURE.md`](./ARCHITECTURE.md) §5.1).
RAG grounding runs over a clinic-guideline corpus; `ragSearch` does not cross the delegate boundary, so
the consumer grounds locally with IDF token overlap (no embed model).

On-device intake. A raw note with fabricated PHI (name, MRN, phone, email, address, date) is reduced to a
de-identified SDQ before grounding or delegation: the SDQ is an allow-list of clinical fields, so
identifiers are dropped structurally, then a guard pass and a redaction report confirm it (`npm run
test:intake`: 7 identifiers stripped, 0 leaked). OCR (`test:ocr`) and STT (`test:stt`) feed the same
de-id pipeline; the image and audio never leave the device, since `ocr` and `transcribe` have no
delegated handler.

Patient handout. The handout is translated (Bergamot NMT, EN to ES/FR/AR/HI/PT and more) and read aloud
(Supertonic TTS) on the consumer (`npm run test:handout`). `translate` and `textToSpeech` do not delegate,
so the patient interaction stays on the device. `HANDOUT_LANG=es SPEAK=1 npm run consumer` writes a `.wav`.

Resilience. With `FALLBACK=1`, an unreachable Hub falls back to a resident model on-device. The real
fallback is MedPsy-1.7B (`QVAC_FALLBACK_SRC=<gguf>`), with 0 peer bytes.

Eval. `npm run eval` scores 5 gold cases across {base, +RAG} and separates the guardrail safety floor
from model reasoning. The real MedPsy-vs-MedGemma numbers are in
[`demo/artifacts/eval-table.txt`](./demo/artifacts/eval-table.txt): tied on the safety floor, MedPsy about
45% fewer tokens. The published "MedPsy-4B beats MedGemma-27B" figure is a benchmark result, not this
5-case set.

Provenance. A clinic LoRA travels with an ed25519-signed manifest; `verifyManifest()` checks the
signature, the adapter hash, and author-in-trusted-set before load (`npm run test:provenance`, 5/5:
genuine verifies; tamper, untrusted, forgery, and metadata-edit are all refused).

Dashboard. `npm run dashboard` is a dependency-free TUI over the JSONL audit logs: the cloud-byte counter
(0), tier lights (delegated / fallback / refused), redaction totals, the roster, and a refused-peer banner.

The reasoning models run for real in this build. MedPsy-4B, MedGemma-4B, and the MedPsy-1.7B fallback are
downloaded from HuggingFace over HTTP (they are not in the QVAC P2P registry) and loaded from local paths.
The non-LLM models (OCR, STT, TTS, embeddings) come only from the P2P registry, which times out for the
larger blobs on a restricted network; they run where the registry is reachable. The pipeline is
model-agnostic, so the small cached models exercise it and MedPsy-4B provides the medical quality.
Remaining gated work: the LoRA finetune, the demo video, and the DoraHacks submission.

## Requirements

- Node.js >= 18 (developed on v26). Linux/macOS/Windows for development; physical phones or a tablet for
  the mobile demo (QVAC does not run on emulators).
- About 5 GB free disk for model files; the Hub wants >= 8 GB RAM for MedPsy-4B (~2.6 GB).

## Setup

```bash
npm install

# 1) Reasoning models. MedPsy and MedGemma are not in the QVAC registry; pull the GGUFs from HuggingFace
#    over HTTP (works on any normal network) and point the env vars at the local files.
mkdir -p models
curl -L https://huggingface.co/qvac/MedPsy-4B-GGUF/resolve/main/medpsy-4b-q4_k_m-imat.gguf       -o models/medpsy-4b.gguf
curl -L https://huggingface.co/qvac/MedPsy-1.7B-GGUF/resolve/main/medpsy-1.7b-q4_k_m-imat.gguf    -o models/medpsy-1.7b.gguf
curl -L https://huggingface.co/unsloth/medgemma-4b-it-GGUF/resolve/main/medgemma-4b-it-Q4_K_M.gguf -o models/medgemma-4b.gguf
export QVAC_MEDPSY_SRC="$PWD/models/medpsy-4b.gguf"      # Hub reasoning model (4B)
export QVAC_FALLBACK_SRC="$PWD/models/medpsy-1.7b.gguf"  # on-device fallback (1.7B)
# MedGemma baseline:  MODEL_SRC=$PWD/models/medgemma-4b.gguf MODEL_LABEL=MedGemma npm run eval

# 2) Intake/output models (OCR, STT, TTS, embeddings) come from the QVAC P2P registry. Pre-pull once on a
#    good network, then run offline.
npm run pull-models
# ONLY=tiny,ocr npm run pull-models   |   GROUP=intake npm run pull-models   (subsets)

# Clinic-formulary LoRA (synthetic dataset, then finetune, then signed adapter):
npm run train:dataset                # writes personalization/data/{train,eval}.jsonl (no model)
QVAC_MEDPSY_SRC=<MedPsy-1.7B.gguf> npm run train      # finetune + sign provenance (needs a base model)

# Or run the whole real pipeline end-to-end and collect artifacts in demo/artifacts/:
QVAC_MEDPSY_SRC=<MedPsy-4B.gguf> npm run verify:real
# ALLOW_DEV=1 npm run verify:real  (dry-run on the dev model)   |   SKIP_PULL=1 / SKIP_INTAKE=1 (subsets)
```

The QVAC registry is P2P and times out for the large non-LLM blobs on a constrained network (they show as
SKIPPED). The small/cached models still run; run `pull-models` on a networked machine to enable the
registry-only models. Tests degrade gracefully either way.

## Run (dev, one machine)

```bash
npm run smoke            # load a model (MODEL=tiny|small, default small) and stream a completion
npm run poc:firewall     # prove an un-rostered pubkey is refused at the handshake

# Live mesh, quickest path (dev model, firewall open):
ALLOW_ALL=1 MODEL=tiny npm run hub        # terminal 1: Hub = MedPsy completion provider
MODEL=tiny npm run consumer               # terminal 2: thin consumer, local grounding + delegated triage
npm run dashboard                         # terminal 3: cloud-byte counter, tier lights, roster

# Firewall path: enroll the device, then un-rostered devices are refused.
npm run whoami                            # on the consumer: print its public key
KEY=<hex> NAME=clinic-phone npm run enroll  # on the Hub: add it to keys/roster.json
npm run hub                               # Hub now allows only rostered devices
CASE=peds-fever npm run consumer          # cases: chest-pain, peds-fever, asthma, diarrhoea, injection
FALLBACK=1 npm run consumer               # Hub unreachable -> consumer answers on a local model

# Guided demo: all 5 beats in order (setup, grounded triage, cable-pull, refusal, fallback) with
# per-beat artifact capture (DEMO_SCRIPT §2/§6):
npm run demo:capture                      # dev model (AUTO=1 no pauses, SPEAK=0 skip TTS)
QVAC_MEDPSY_SRC=<gguf> EMBED=large npm run demo:capture   # real run; record the video from this

# Fan-out: many consumers, one Hub, concurrently.
N=3 npm run fanout                        # 3 consumers at once; all served, 0 cloud bytes each
QVAC_MEDPSY_SRC=<gguf> N=3 npm run fanout  # on the real MedPsy-4B Hub (proof: demo/artifacts/fanout-proof.txt)

# On-device intake: a raw note is de-identified before anything leaves the phone.
npm run test:intake                       # PHI stripped, SDQ extracted (no model)
INTAKE_FILE=demo/sample-note.txt npm run consumer   # raw note -> de-id -> SDQ -> delegated triage

# OCR front-end: a photo of a label/referral; the image never leaves the device.
npm run make:label                        # render the synthetic med-label -> demo/sample-label.png
npm run test:ocr                          # OCR -> de-id -> SDQ (Part A always; real OCR if cached)
OCR_FILE=demo/sample-label.png npm run consumer

# STT front-end: a spoken consult; the audio never leaves the device.
npm run make:audio                        # espeak+ffmpeg -> demo/sample-consult.wav (16 kHz mono)
npm run test:stt                          # transcript -> de-id -> SDQ (Part A); real STT if cached
AUDIO_FILE=demo/sample-consult.wav npm run consumer

# Patient handout: translate + read aloud on-device.
npm run test:handout                      # WAV encoder + translate/TTS params (Part A); real models if cached
HANDOUT_LANG=es SPEAK=1 npm run consumer  # triage -> Spanish handout + spoken .wav (Bergamot + Supertonic)
```

The consumer holds no embed model and no corpus weight: it grounds locally over the public guideline
corpus (IDF token overlap) and delegates only the MedPsy completion, because `ragSearch` does not cross
the delegate boundary (`docs/SDK_NOTES.md` "What delegates"; `demo/artifacts/rag-delegation-verdict.txt`).
For real medical quality, set `QVAC_MEDPSY_SRC=<gguf>` on both sides (same model). To run several nodes on
one machine, add `QVAC_ISOLATE=1` to give each its own `~/.qvac`.

## Layout

See [`BUILD_PLAN.md`](./BUILD_PLAN.md) §5. The inference core uses only `@qvac/sdk` and is device-agnostic,
so the Hub runs unchanged on a laptop (Node) or a tablet (Expo).

## License

[Apache-2.0](./LICENSE).
