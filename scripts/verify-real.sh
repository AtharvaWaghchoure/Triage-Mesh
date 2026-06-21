#!/usr/bin/env bash

set -u
cd "$(dirname "$0")/.." || exit 1
ART=demo/artifacts
mkdir -p "$ART" audit keys

PASS=(); FAIL=(); SKIP=()
c(){ printf '\033[%sm%s\033[0m' "$1" "$2"; }
hdr(){ printf '\n%s\n' "$(c '1' "── $1 ──────────────────────────────────")"; }
ok(){ PASS+=("$1"); printf '  %s\n' "$(c '32' " $1")"; }
no(){ FAIL+=("$1"); printf '  %s\n' "$(c '31' " $1")"; }
sk(){ SKIP+=("$1"); printf '  %s\n' "$(c '33' "  $1")"; }

step(){
  local name="$1" log="$2"; shift 3
  hdr "$name"
  if "$@" >"$log" 2>&1; then ok "$name   ($log)"; tail -n 3 "$log" | sed 's/^/    /'
  else no "$name   (see $log)"; tail -n 8 "$log" | sed 's/^/    /'; fi
}

hdr "preflight"
command -v node >/dev/null 2>&1 || { echo "  node not found, install Node >=18"; exit 1; }
echo "  node $(node -v)"
if [ ! -d node_modules ]; then
  echo "  installing deps (npm install)..."
  npm install >"$ART/npm-install.log" 2>&1 || { echo "  npm install FAILED, see $ART/npm-install.log"; exit 1; }
fi

DEV=0
if [ -z "${QVAC_MEDPSY_SRC:-}" ]; then
  if [ "${ALLOW_DEV:-}" = "1" ]; then
    DEV=1; export MODEL="${MODEL:-tiny}"
    echo "  $(c '33' " QVAC_MEDPSY_SRC unset, DEV dry-run on MODEL=$MODEL (numbers are NOT real MedPsy).")"
  else
    cat <<'EOF'
   QVAC_MEDPSY_SRC is not set, this script verifies the REAL MedPsy pipeline.
    Get the model and point at it, e.g.:
      pip install -U "huggingface_hub[cli]"
      huggingface-cli download qvac/MedPsy-4B-GGUF --include '*Q4_K_M*.gguf' --local-dir ./models/medpsy
      export QVAC_MEDPSY_SRC="$PWD/models/medpsy/$(ls models/medpsy | grep -i gguf | head -1)"
    Then re-run.  (Or: ALLOW_DEV=1 bash scripts/verify-real.sh  to dry-run on the dev model.)
EOF
    exit 1
  fi
else
  [ -f "$QVAC_MEDPSY_SRC" ] || { echo "   QVAC_MEDPSY_SRC=$QVAC_MEDPSY_SRC, file not found"; exit 1; }
  echo "  MedPsy: $QVAC_MEDPSY_SRC"
  export EMBED="${EMBED:-large}"
fi

step "SDK smoke (load + stream)"        "$ART/smoke.log"        -- npm run smoke

if [ "${SKIP_PULL:-}" = "1" ]; then sk "pull-models (SKIP_PULL=1)"; else
  step "pull-models (warm every cache)" "$ART/pull-models.log"  -- npm run pull-models
fi

step "grounded triage on MedPsy"        "$ART/demo-triage.log"  -- npm run demo:triage

step "eval, MedPsy (base vs +RAG)"     "$ART/eval-medpsy.log"  -- npm run eval
cp -f "$ART/eval-medpsy.log" "$ART/eval-table.txt" 2>/dev/null || true
if [ "$DEV" = "1" ]; then
  sk "eval, MedGemma baseline (dev dry-run; skipped)"
else
  step "eval, MedGemma baseline"       "$ART/eval-medgemma.log" -- env -u QVAC_MEDPSY_SRC MODEL=medgemma npm run eval
fi

hdr "live mesh, Hub + consumer (delegated MedPsy completion)"
HUB_LOG="$ART/hub.log"
HUB_PID=""
cleanup(){ [ -n "$HUB_PID" ] && kill "$HUB_PID" 2>/dev/null; wait "$HUB_PID" 2>/dev/null; }
trap cleanup EXIT
ALLOW_ALL=1 npm run hub >"$HUB_LOG" 2>&1 &
HUB_PID=$!
echo "  Hub starting (pid $HUB_PID), waiting for it to go LIVE (model load can take a few min)..."
LIVE=0
for _ in $(seq 1 360); do
  if grep -q "Clinic Hub is LIVE" "$HUB_LOG" 2>/dev/null; then LIVE=1; break; fi
  if ! kill -0 "$HUB_PID" 2>/dev/null; then break; fi
  sleep 1
done
if [ "$LIVE" = "1" ]; then
  ok "Hub LIVE   ($HUB_LOG)"; grep -m1 "public key" "$HUB_LOG" | sed 's/^/    /'
  step "consumer, delegated triage"    "$ART/consumer.log"      -- npm run consumer
  grep -E "cloud inference bytes|bytes to Hub peer|TRIAGE ·" "$ART/consumer.log" | sed 's/^/    /' || true
else
  no "Hub did not reach LIVE   (see $HUB_LOG)"; tail -n 10 "$HUB_LOG" | sed 's/^/    /'
  sk "consumer, delegated triage (Hub never came up)"
fi

if [ "${SKIP_INTAKE:-}" = "1" ]; then sk "OCR + STT intake (SKIP_INTAKE=1)"; else
  hdr "multimodal intake (IMAGE/AUDIO never leave the device)"
  npm run make:label >"$ART/make-label.log" 2>&1 && echo "  made demo/sample-label.png" || sk "make:label (need python3 + Pillow)"
  npm run make:audio >"$ART/make-audio.log" 2>&1 && echo "  made demo/sample-consult.wav" || sk "make:audio (need espeak + ffmpeg)"

  if [ "$LIVE" = "1" ] && [ -f demo/sample-label.png ]; then
    step "consumer, OCR photo -> triage"  "$ART/consumer-ocr.log"  -- env OCR_FILE=demo/sample-label.png npm run consumer
  else sk "consumer, OCR (no Hub or no sample image)"; fi
  if [ "$LIVE" = "1" ] && [ -f demo/sample-consult.wav ]; then
    step "consumer, STT voice -> triage"  "$ART/consumer-stt.log"  -- env AUDIO_FILE=demo/sample-consult.wav npm run consumer
  else sk "consumer, STT (no Hub or no sample audio)"; fi

  if [ "$LIVE" = "1" ]; then
    step "consumer, handout translate+speak" "$ART/consumer-handout.log" -- env HANDOUT_LANG="${HANDOUT_LANG:-es}" SPEAK=1 npm run consumer
  else sk "consumer, handout (no Hub)"; fi

  step "test:ocr (real OCR if cached)"    "$ART/test-ocr.log"      -- npm run test:ocr
  step "test:stt (real STT if cached)"    "$ART/test-stt.log"      -- npm run test:stt
  step "test:handout (real translate+TTS)" "$ART/test-handout.log" -- npm run test:handout
fi

cleanup; HUB_PID=""; trap - EXIT

step "firewall-rejection PoC (headline)" "$ART/firewall-poc.log" -- npm run poc:firewall

hdr "SUMMARY"
printf '  passed: %s   failed: %s   skipped: %s\n' \
  "$(c '32' "${#PASS[@]}")" "$(c '31' "${#FAIL[@]}")" "$(c '33' "${#SKIP[@]}")"
for s in "${FAIL[@]:-}"; do [ -n "$s" ] && printf '    %s\n' "$(c '31' " $s")"; done
for s in "${SKIP[@]:-}"; do [ -n "$s" ] && printf '    %s\n' "$(c '33' "  $s")"; done
echo
echo "  artifacts -> $ART/   (eval table: $ART/eval-table.txt · audit: audit/*.jsonl)"
echo "  Next: record the demo video from THIS run so every number matches (BUILD_PLAN §6 Day 4)."
[ "${#FAIL[@]}" -eq 0 ]
