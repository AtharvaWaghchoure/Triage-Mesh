# Remote APIs, Attestation

**Triage Mesh performs ZERO remote inference. No prompt, no patient data, and no model
weights ever leave the trusted devices, and nothing is ever sent to a cloud or third-party API.**

## What this project uses for AI

| Capability | How it runs | Where |
|------------|-------------|-------|
| Medical reasoning (MedPsy-4B) | `@qvac/sdk` local inference | on the Clinic Hub device |
| Local fallback (MedPsy-1.7B) | `@qvac/sdk` local inference | resident on each phone |
| Embeddings / RAG | `@qvac/sdk` (`embed`, `ragSearch`) | on the Clinic Hub device |
| OCR / transcription / TTS / translation | `@qvac/sdk` | on the consumer device |
| Cross-device reasoning | `@qvac/sdk` **delegated inference** over E2E-encrypted Hyperswarm P2P | device <-> device on the LAN |

## What crosses the network

- **To any cloud / remote server: 0 bytes.** There is no cloud in the loop. A live byte
  counter asserts `cloudBytes === 0` for the entire run (see `src/privacy/bytecounter.js`).
- **Between peers (LAN only, E2E-encrypted):** only the *structured, de-identified clinical
  query* and the model's output tokens. Raw audio, raw images, and patient identifiers never
  leave the originating device, intake and de-identification happen on-device before delegation.

## How to verify

Run the demo and inspect `audit/*.jsonl` from that run: every inference record carries
`bytesToCloud: 0` and the exact `bytesToPeer` payload (the de-identified query). To prove the
mesh survives without the internet, cut the Hub machine's internet uplink mid-run (unplug the
WAN cable or disable the upstream connection) while keeping the local Wi-Fi up; rostered peers
keep working over the LAN and local DHT, because no step ever depended on a cloud.

No `fetch`/HTTP calls to any inference provider exist in this codebase. The only network
activity is QVAC's peer-to-peer transport and (optionally, once) model downloads during setup,
which are disabled at demo time (models are pre-pulled).
