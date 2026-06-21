# Day-1 Tablet Spike, keep the Mobile track open (or rule it out)

**Goal:** in ~1-2 hours, answer one question: *can a retail Android/iOS tablet host the Hub
role (MedPsy-4B + `startQVACProvider` + a small RAG workspace) acceptably?*

- **Pass** -> use a tablet as the Hub from the start. Then a Psy->Mobile switch is a ~2-4 h
  relabel + re-shoot (the code already runs on mobile), and both tracks stay open by construction.
- **Fail** -> use a laptop Hub, commit to **Psy**, and treat Mobile as off the table (don't bank on it).

Why this is decisive: the QVAC Expo tutorial only *documents* LLM inference on mobile. It does
**not** confirm the provider role, RAG, or 4B-model loads on a phone/tablet. So we verify, we
don't assume. (Also: QVAC does **not** run on emulators, use a **physical** device.)

## Hardware
- One **retail tablet, >= 8 GB RAM** (e.g. recent iPad / Galaxy Tab S-series). MedPsy-4B Q4_K_M
  is ~2.6 GB on disk; loaded + RAG + serving peers needs real headroom.
- 2+ phones as consumers (for the multi-peer part of the check).
- A dev laptop for the Expo toolchain (the QVAC CLI runs on desktop only; mobile is a deploy target).

## Steps
1. **Boot the Expo example.** Get the documented Expo LLM demo (Llama-3.2-1B) streaming on the
   physical tablet with GPU acceleration. Confirms BareKit + the toolchain on this device.
   -> https://docs.qvac.tether.io/tutorials/expo/
2. **Load MedPsy-4B on the tablet.** Swap the model for `MedPsy-4B` (Q4_K_M). Measure: load time,   peak RAM, TTFT, tok/s for a real clinical prompt. **Pass bar:** loads without OOM and streams
   at a usable rate (rough target >= 5 tok/s; tune `ctx_size` down if needed).
3. **Provider role on the tablet.** Call `startQVACProvider({ firewall: { mode:'allow',   publicKeys:[...] } })` on the tablet and have one phone `loadModel({ delegate })` + `completion`.
   **Pass bar:** a phone gets a streamed answer from the tablet over LAN P2P.
4. **RAG on the tablet (or decide to move it).** Try `embed` + a tiny `ragIngest`/`ragSearch`
   workspace on the tablet. If RAG is unsupported/too heavy on mobile, fall back: ship the Hub
   without on-device RAG for the Mobile build, or pre-compute embeddings. Note the decision.
5. **Two concurrent consumers.** Confirm the tablet serves 2 phones at once without falling over.

## Record (this is part of the evidence bundle)
For each step: /, device model, RAM, load time, TTFT, tok/s, and any error text. Drop it in
`docs/spike-results.md`. These numbers also feed the eval table and the hardware-proof artifact.

## Decision
- All steps  -> **tablet Hub**; update BUILD_PLAN §0 hardware note; Mobile stays a cheap option.
- Step 2 or 3  -> **laptop Hub, Psy-only**; record why; stop spending time on Mobile.
