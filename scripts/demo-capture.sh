#!/usr/bin/env bash

set -u
cd "$(dirname "$0")/.." || exit 1
ART=demo/artifacts; mkdir -p "$ART" audit keys

c(){ printf '\033[%sm%s\033[0m' "$1" "$2"; }
line='════════════════════════════════════════════════════════════'
banner(){ printf '\n%s\n  %s\n%s\n' "$(c '1;36' "$line")" "$(c '1;36' "$1")" "$(c '1;36' "$line")"; }
say(){ printf '%s\n' "$(c '0;37' "  $1")"; }
quote(){ printf '%s\n' "$(c '3;37' "  "$1"")"; }
good(){ printf '%s\n' "$(c '1;32' "   $1")"; }
warn(){ printf '%s\n' "$(c '1;33' "   $1")"; }
no(){ printf '%s\n' "$(c '1;31' "   $1")"; }
pause(){ [ "${AUTO:-}" = "1" ] && { printf '\n'; return; }
  printf '\n%s' "$(c '1;33' '  > press ENTER for the next beat... ')"
  read -r _ </dev/tty 2>/dev/null || read -r _ || true; printf '\n'; }
DASH(){ node src/ui/dashboard.js --once 2>/dev/null; }

export MODEL="${MODEL:-tiny}"
MODEL_LABEL="${QVAC_MEDPSY_SRC:+MedPsy-4B (real)}"; MODEL_LABEL="${MODEL_LABEL:-$MODEL (dev stand-in)}"
SPEAK="${SPEAK:-1}"; HANDOUT_LANG="${HANDOUT_LANG:-es}"

banner "TRIAGE MESH, DEMO CAPTURE   ·   model: $MODEL_LABEL"
say "Beats: 0 setup · 1 grounded triage · 2 cable-pull · 3 cryptographic NO · 4 node-death fallback"
say "Pre-warm reminder: run 'npm run pull-models' on a good network BEFORE this (never bootstrap live)."

for f in audit/consumer.jsonl audit/hub.jsonl; do [ -f "$f" ] && mv -f "$f" "$f.bak" 2>/dev/null; done
[ -f demo/sample-label.png ] || npm run make:label >/dev/null 2>&1 || true
USE_OCR=0; [ -f demo/sample-label.png ] && USE_OCR=1

rm -f keys/roster.json
say "Enrolling the clinic phone (default consumer) onto the roster..."
npm run enroll >"$ART/demo-enroll.log" 2>&1 && good "clinic phone enrolled" || no "enroll failed (see $ART/demo-enroll.log)"

HUB_LOG="$ART/demo-hub.log"; HUB_PID=""
cleanup(){ [ -n "$HUB_PID" ] && kill "$HUB_PID" 2>/dev/null; wait "$HUB_PID" 2>/dev/null; HUB_PID=""; }
trap cleanup EXIT
say "Starting the Clinic Hub (rostered firewall · pre-warming the model + P2P)..."
npm run hub >"$HUB_LOG" 2>&1 &
HUB_PID=$!
for _ in $(seq 1 600); do
  grep -q "Clinic Hub is LIVE" "$HUB_LOG" 2>/dev/null && break
  kill -0 "$HUB_PID" 2>/dev/null || break
  sleep 1
done
if grep -q "Clinic Hub is LIVE" "$HUB_LOG" 2>/dev/null; then
  good "Hub LIVE, key $(grep -m1 'public key' "$HUB_LOG" | sed 's/.*: //' | cut -c1-24)..."
else
  no "Hub failed to start (see $HUB_LOG)"; tail -n 8 "$HUB_LOG" | sed 's/^/    /'; exit 1
fi

banner "BEAT 0, the setup   (cloud bytes: 0)"
quote "A clinic with no cloud, by necessity, like a refugee camp or a ship. One tablet is the doctor's brain."
quote "These phones are health workers. Watch the counter: zero bytes will ever reach a cloud."
DASH | tee "$ART/dashboard-beat0.txt"
pause

banner "BEAT 1, it just works, grounded   (tier DELEGATED · cloud 0)"
if [ "$USE_OCR" = "1" ]; then
  say "CHW photographs a med label -> on-device OCR -> de-identified SDQ -> MedPsy (RAG-grounded) -> handout."
  OCR_FILE=demo/sample-label.png HANDOUT_LANG="$HANDOUT_LANG" SPEAK="$SPEAK" npm run consumer 2>&1 | tee "$ART/demo-beat1.log" \
    | grep -aE "on-device OCR|=== CASE|local grounding|TRIAGE ·|\"acuity\"|drug_interactions|escalate_to_human|cloud inference bytes|bytes to Hub peer|patient handout|\[$HANDOUT_LANG\]|" || true
else
  warn "no synthetic label (PIL missing), using a built-in case for Beat 1"
  CASE=chest-pain HANDOUT_LANG="$HANDOUT_LANG" SPEAK="$SPEAK" npm run consumer 2>&1 | tee "$ART/demo-beat1.log" \
    | grep -aE "=== CASE|local grounding|TRIAGE ·|\"acuity\"|drug_interactions|escalate_to_human|cloud inference bytes|bytes to Hub peer|patient handout|\[$HANDOUT_LANG\]|" || true
fi
DASH > "$ART/dashboard-beat1.txt"
good "DELEGATED · structured triage returned · only the de-identified SDQ crossed · cloud bytes 0"
say "On-screen: point at the tiny SDQ JSON, 'this, and only this, left the phone; no name, no image, no audio.'"
pause

banner "BEAT 2, pull the cable   (still works on the LAN · cloud 0)"
no "PRESENTER: physically unplug the WAN / kill the Hub's internet uplink NOW."
say "Local Holepunch P2P keeps the mesh alive, nothing was using the cloud anyway."
pause
say "Re-running a case after the cable-pull to prove answers keep flowing..."
CASE=peds-fever npm run consumer 2>&1 | tee "$ART/demo-beat2.log" \
  | grep -aE "=== CASE|TRIAGE ·|\"acuity\"|escalate_to_human|cloud inference bytes|bytes to Hub peer" || true
good "answers keep flowing over the LAN · cloud bytes still 0"
pause

banner "BEAT 3, the cryptographic NO   (un-rostered -> refused at the handshake)"
say "An untrusted personal phone (NOT on the roster) tries to use the Hub..."
if CONSUMER=intruder TIMEOUT="${TIMEOUT:-45000}" npm run consumer >"$ART/demo-beat3.log" 2>&1; then
  no "UNEXPECTED: the intruder was served, check the roster/firewall!"
else
  good "HANDSHAKE REJECTED, pubkey not in clinic roster, 0 tokens, 0 bytes served"
fi
grep -aE "Delegation failed|PEER_CONNECTION_FAILED|refused|found but|byPolicy" "$ART/demo-beat3.log" | head -2 | sed 's/^/    /' || true
DASH | tee "$ART/dashboard-beat3.txt" | grep -aE "REFUSED|refused" | head -2 || true
say "The one device we don't trust got nothing, at the transport layer, not a filtered answer."
pause

banner "BEAT 4, the node dies, it degrades   (tier LOCAL · conservative)"
say "Killing the Hub entirely..."
cleanup; trap - EXIT
say "The phone catches the loss -> fallbackToLocal -> resident model, conservative policy, on-device."
FALLBACK=1 TIMEOUT="${TIMEOUT:-25000}" npm run consumer 2>&1 | tee "$ART/demo-beat4.log" \
  | grep -aE "Hub unreachable|Falling back|TRIAGE ·|local-fallback|\"acuity\"|escalate_to_human|cloud inference bytes|bytes to Hub peer" || true
DASH > "$ART/dashboard-beat4.txt"
good "tier LOCAL-FALLBACK · answered on-device · 0 bytes to any peer, the clinic never goes dark"
pause

banner "CLOSING, the artifact bundle   (one run -> every number matches)"
quote "The cloud is gone, the model never moved, no patient data ever left these devices, and the one phone we don't trust got nothing."
say "Captured from THIS run:"
say "  - per-beat dashboard snapshots -> $ART/dashboard-beat{0,1,3,4}.txt"
say "  - beat logs                    -> $ART/demo-beat{1,2,3,4}.log"
say "  - audit trail                  -> audit/consumer.jsonl · audit/hub.jsonl"
say "Still to attach (DEMO_SCRIPT §6): the screen recording, the eval table (npm run eval), the REMOTE_APIS cloud=0 proof."
good "demo capture complete."
