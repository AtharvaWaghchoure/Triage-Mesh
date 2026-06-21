# SDK Ground-Truth Notes (`@qvac/sdk@0.13.3`)

Verified by inspecting the installed package types + importing in Node v26. Build against THIS, not the prose docs, where they differ.

## Runtime
- SDK imports cleanly in Node v26 (493 exports). Underlying components run on **Bare**; off-Bare
  it spawns **one Bare worker + one RPC client per app**. One mesh node = one process.
- **Mobile:** Expo tutorial only demonstrates LLM inference. QVAC does **not** run on emulators,  physical device required. Provider/RAG-on-mobile is unverified -> that's the `TABLET_SPIKE.md` job.

## Peer identity (the key unlock)
- A node's Hyperswarm keypair is derived from the **`QVAC_HYPERSWARM_SEED`** env var
  (`envSchema: { QVAC_HYPERSWARM_SEED: string }`). Set it **before** the first SDK call.
- `startQVACProvider({ firewall })` returns `{ publicKey, success }`. Idempotent.
- Non-allow-listed peers: their raw sockets are **destroyed, no RPC served** (the "refused" beat).

## Firewall + delegation (confirmed Zod schemas)
```
firewall: { mode: "allow" | "deny" (default "allow"), publicKeys: string[] }   // on startQVACProvider
delegate: { providerPublicKey: string,            // required
            timeout?: number, healthCheckTimeout?: number,            fallbackToLocal?: boolean,             // default false
            forceNewConnection?: boolean }          // on loadModel
```
- Consumer connects directly with the provider's public key (`dht.connect(pk)`), no topic.
- **VERIFIED consumer call:** `loadModel({ modelSrc: <model the Hub runs>, delegate: { providerPublicKey, fallbackToLocal, timeout } })`.
  The consumer **must name `modelSrc`** (modelType is inferred from it); a bare `delegate` with no
  modelSrc fails Zod union validation. Connection failure surfaces as `DELEGATE_CONNECTION_FAILED`
  / `PEER_NOT_FOUND` (code 53701), that's also what an un-rostered peer gets (the "refused" beat).

## What delegates across the P2P boundary, DECISIVE (read before designing the consumer)
**Only the request types that have a `delegatedHandler` in the worker's handler registry are
forwarded to the provider. Everything else runs on the *local* worker.** Verified by reading
`dist/server/rpc/handler-registry.js` + `handler-selection.js` (`selectHandler` picks the
delegated handler *only if one exists* and the model is delegated):

| Delegates to the Hub  | Local-only (never delegates)  |
|---|---|
| `completionStream` (the MedPsy reasoning) | **`rag` (ingest/search/...)** · `embed` |
| `loadModel` / `unloadModel` (lifecycle) | `transcribe` · `translate` · `classify` |
| `heartbeat` · `cancel` (broad only) | `textToSpeech` · `ocrStream` · `diffusion` · `finetune` |

**=> `ragSearch` does NOT delegate.** A consumer that loads an embed model with `{delegate}` and
calls `ragSearch({workspace:"clinic"})` hits the *local* `handleRag` -> `hasRagWorkspaceStorage()`
is a local `fs.existsSync` (`rag-workspace-manager.js`) -> returns **`[]`** for a workspace it never
ingested. The query-embed step couldn't cross the wire either: `embed` has no delegated handler and
`getModel()` **throws `ModelIsDelegatedError`** on a delegated model (`model-registry.js`).
(The single-machine `npm run test:rag-delegate` instead dies on a `~/.qvac/.worker.lock` collision
, two SDK workers, one box, which is why the *source* is the authority here, not that run.)

**Architecture consequence:** the one cross-device inference primitive is **delegated completion, where the *consumer* authors the full prompt and the Hub just runs MedPsy on it** (the provider does
not inject RAG/system context into a delegated completion). So grounding must be in the prompt the
consumer sends. Since the clinic-guideline corpus is **public reference text, not PHI**, the thin
consumer can bundle the small corpus and do *lightweight local selection* (keyword/section, **no
265 MB embed model**) -> build the grounded, de-identified prompt -> delegate the completion. Real
semantic RAG on the consumer is an **optional** upgrade (ship EmbeddingGemma-300M ~ 265 MB); it is
not required for grounding. The Hub keeps the full RAG corpus for its own walk-up triage path.

## Models, IMPORTANT
- **MedPsy is NOT a bundled constant.** (Google's MedGemma IS: `MEDGEMMA_4B_IT_Q8_0`,  `MEDGEMMA_4B_IT_Q4_1`, handy as the eval baseline to beat.) Resolve MedPsy via
  `modelRegistrySearch`/`modelRegistryList`, or load the GGUF directly (`QVAC_MEDPSY_SRC=path`).
  See `src/models.js`.
- Confirmed constants we use: `SMOLLM2_360M_INST_Q8` (smallest, PoC), `LLAMA_3_2_1B_INST_Q4_0`,  `QWEN3_1_7B_INST_Q4`, `QWEN3_4B_INST_Q4_K_M`, `GTE_LARGE_FP16`,  `PARAKEET_SORTFORMER_4SPK_V2_1_Q8_0`, `PARAKEET_TDT_0_6B_V3_Q8_0`, `OCR_LATIN_RECOGNIZER_1`
  (+ `OCR_CRAFT_DETECTOR`), `BERGAMOT` (+ `BERGAMOT_EN_xx`/`xx_EN` pairs), `TTS_EN_SUPERTONIC_Q8_0`,  Chatterbox TTS family.

## Inference
- `completion()` -> `CompletionRun { events: AsyncIterable, final: Promise, ...deprecated tokenStream }`.
  `src/sdk/qvac.js#streamText` handles both shapes.
- `modelConfig`: `{ ctx_size?, temp?, top_p?, top_k?, seed?, gpu_layers?, lora?, ... }`.
- RAG suite present: `embed, ragChunk, ragIngest, ragSearch, ragSaveEmbeddings, ragReindex,  ragListWorkspaces, ragCloseWorkspace, ragDeleteWorkspace, ragDeleteEmbeddings`.
- Intake/output present: `transcribe(Stream)`, `ocr`, `translate`, `textToSpeech(Stream)`.
- **OCR (confirmed call):** `loadModel({ modelSrc: OCR_LATIN_RECOGNIZER_1, modelConfig: { langList:["en"],  useGPU, magRatio, lowConfidenceThreshold, ... } })` then `ocr({ modelId, image: <path|Buffer>, options:{paragraph} })`
  -> `{ blocks: Promise<[{text,bbox,confidence}]>, blockStream, stats }`. The CRAFT detector is bundled
  (`detectorModelSrc` optional). **`ocr` is LOCAL-only** (no delegated handler), run it on the device
  that holds the image.  The recognizer (~15 MB) + detector (~83 MB) ONNX blobs pull from the QVAC P2P
  **registry**; on a bandwidth-limited / seeder-poor network the first load can `REQUEST_TIMEOUT`
  (`MODEL_LOAD_FAILED`). Pre-pull on a good network; cached loads are instant. (Same story will apply to
  Parakeet STT and MedPsy GGUF, pre-pull all non-LLM models before a demo.)
- **STT (confirmed call):** `loadModel({ modelSrc: PARAKEET_TDT_0_6B_V3_Q8_0, modelType:"parakeet-transcription" })`
  then `transcribe({ modelId, audioChunk: <path|Buffer> })` -> text (or pass `metadata:true` -> segments).
  Diarization: load `PARAKEET_SORTFORMER_4SPK_V2_1_Q8_0` (modelType inferred), `transcribe(...)` returns
  `Speaker N: Xs - Ys` lines -> slice + re-transcribe per turn for speaker-attributed text. Audio wants
  **16 kHz mono wav**. `transcribe` is LOCAL-only (no delegated handler), run on the device with the audio.
- **Translate (confirmed call):** two modes (Zod union). NMT (Bergamot): `translate({ modelId, text,  stream, modelType:"nmt" })`, the language PAIR *is* the loaded model (`BERGAMOT_EN_ES`, `BERGAMOT_EN_FR`,  ... resolved off the SDK namespace; no `from`/`to` in the params). LLM: `translate({ modelId, text, stream,  modelType:"llm", from?, to, context? })`. Both return `{ tokenStream, text:Promise<string>, stats }`.
  Thin-consumer choice = NMT (small dedicated model, no LLM needed). `translate` is LOCAL-only.
- **TTS (confirmed call):** `loadModel({ modelSrc: TTS_EN_SUPERTONIC_Q8_0, modelConfig:{ ttsEngine:"supertonic",  language:"en"|"es"|"fr"|"ko"|"pt", voice?, ttsSpeed? } })` then `textToSpeech({ modelId, text, stream:false })`
  -> `{ buffer: Promise<number[]> PCM, bufferStream, done }`. We wrap the PCM in a dependency-free WAV
  (`src/output/tts.js` `pcmToWav`; sample rate from `stats.totalSamples/audioDuration` else `TTS_SR`/44.1 kHz).
  `textToSpeech` is LOCAL-only, the patient-facing handout is produced on the consumer, nothing crosses.
- Ops: `heartbeat, downloadAsset, getModelInfo, modelRegistry{List,Search,GetModel}, cancel,  deleteCache, suspend/resume/state, profiler, close`.

## Runtime questions, RESOLVED by running the PoC
1.  `startQVACProvider({})` binds an identity **without** a model (the discover path works).
2.  `loadModel({ delegate })` needs **`modelSrc`** (not a bare delegate); modelType is inferred.
3.  Firewall-refusal vs dead-peer IS distinguishable (live, via `enroll`->`hub`->`consumer`). Both
   throw `DELEGATE_CONNECTION_FAILED` (code 53701), but the inner message differs:
   - **un-rostered (refused):** provider *"was **found** but a connection could not be established
     (NAT/holepunch failure: `PEER_CONNECTION_FAILED`)"*, the Hub is reachable on the DHT but
     destroys the un-allow-listed peer's socket at the Noise handshake.
   - **dead / wrong key:** provider *"**was not found** on the DHT (`PEER_NOT_FOUND`)"*.
   So "found-but-connection-failed" => refused-by-policy; "not-found" => offline/unknown. A rostered
   peer connects to the *same* Hub key in the same run -> served. (Demo tip: surface the found-vs-not
   distinction in the UI.)
