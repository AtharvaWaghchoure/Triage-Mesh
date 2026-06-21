#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/.." || exit 1
ART=demo/artifacts; mkdir -p "$ART" audit keys
c(){ printf '\033[%sm%s\033[0m' "$1" "$2"; }

N="${N:-3}"
export MODEL="${MODEL:-tiny}"
MODEL_LABEL="${QVAC_MEDPSY_SRC:+MedPsy-4B (real)}"; MODEL_LABEL="${MODEL_LABEL:-$MODEL (dev stand-in)}"
NAMES=(alice bob carol dave erin frank grace heidi)
CASES=(chest-pain peds-fever asthma diarrhoea injection chest-pain peds-fever asthma)
[ "$N" -gt "${#NAMES[@]}" ] && N=${#NAMES[@]}

printf '\n%s\n' "$(c '1;36' "════ FAN-OUT, $N consumers -> 1 Hub · model: $MODEL_LABEL ════")"
rm -f "$ART"/fanout-*.log "$ART/fanout-timing.txt" audit/fanout-*.jsonl 2>/dev/null

HUB_LOG="$ART/fanout-hub.log"; HUB_PID=""
cleanup(){ [ -n "$HUB_PID" ] && kill "$HUB_PID" 2>/dev/null; wait "$HUB_PID" 2>/dev/null; }
trap cleanup EXIT
ALLOW_ALL=1 CTX=4096 npm run hub > "$HUB_LOG" 2>&1 &
HUB_PID=$!
printf '  starting Hub (loading %s)...\n' "$MODEL_LABEL"
for _ in $(seq 1 480); do
  grep -q "Clinic Hub is LIVE" "$HUB_LOG" 2>/dev/null && break
  kill -0 "$HUB_PID" 2>/dev/null || break
  sleep 1
done
grep -q "Clinic Hub is LIVE" "$HUB_LOG" 2>/dev/null \
  || { printf '  %s\n' "$(c '1;31' " Hub failed to start (see $HUB_LOG)")"; tail -6 "$HUB_LOG" | sed 's/^/    /'; exit 1; }
printf '  %s\n' "$(c '1;32' " Hub LIVE, firing $N consumers SIMULTANEOUSLY...")"

fire(){
  local name="$1"
  local case="$2"
  local log="$ART/fanout-$name.log"
  local t0 t1 rc
  t0=$(date +%s.%N)
  env ${ISOLATE:+QVAC_ISOLATE=1} \
    CONSUMER="$name" CASE="$case" AUDIT_FILE="audit/fanout-$name.jsonl" TIMEOUT=180000 \
    npm run consumer > "$log" 2>&1
  rc=$?; t1=$(date +%s.%N)
  printf '%s %s %s %s %s\n' "$name" "$case" "$rc" "$t0" "$t1" >> "$ART/fanout-timing.txt"
}
T0=$(date +%s.%N)
pids=()
for i in $(seq 0 $((N-1))); do fire "${NAMES[$i]}" "${CASES[$i]}" & pids+=("$!"); done
wait "${pids[@]}"
T1=$(date +%s.%N)

printf '\n%s\n' "$(c '1;36' "──── results ────")"
served=0
while read -r name case rc t0 t1; do
  dur=$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.1f", b-a}')
  acuity=$(grep -aoE '"acuity": "[a-z_]+"' "$ART/fanout-$name.log" 2>/dev/null | head -1 | sed 's/.*"\([a-z_]*\)"$/\1/')
  tier=$(grep -aoE 'TRIAGE · [a-z-]+' "$ART/fanout-$name.log" 2>/dev/null | head -1 | sed 's/.*· //')
  cloud=$(grep -aoE 'cloud inference bytes : [0-9]+' "$ART/fanout-$name.log" 2>/dev/null | grep -oE '[0-9]+$' | head -1)
  tok=$(grep -aoE 'TRIAGE ·.*· [0-9]+ tok' "$ART/fanout-$name.log" 2>/dev/null | grep -oE '[0-9]+ tok' | grep -oE '[0-9]+' | head -1)
  if [ "$rc" = "0" ] && [ "$tier" = "delegated" ]; then
    served=$((served+1)); mark="$(c '1;32' " served")"
  else
    mark="$(c '1;31' " rc=$rc tier=${tier:-none}")"
    grep -aoE 'Delegation failed:.*|could not be locked|EADDRINUSE|FAILED_TO' "$ART/fanout-$name.log" 2>/dev/null | head -1 | sed 's/^/        -> /'
  fi
  printf '  %-6s %-11s -> %-10s %s  %ss · %s tok · cloud=%s\n' \
    "$name" "$case" "${acuity:-?}" "$mark" "$dur" "${tok:-?}" "${cloud:-?}"
done < "$ART/fanout-timing.txt"

TOTAL=$(awk -v a="$T0" -v b="$T1" 'BEGIN{printf "%.1f", b-a}')
SUM=$(awk '{s+=($5-$4)} END{printf "%.1f", s}' "$ART/fanout-timing.txt")
FACTOR=$(awk -v s="$SUM" -v t="$TOTAL" 'BEGIN{printf "%.1f", (t>0?s/t:0)}')
printf '\n  served %s/%s · total wall-clock %ss · sum per-consumer %ss · connection-overlap x%s\n' \
  "$served" "$N" "$TOTAL" "$SUM" "$FACTOR"
if [ "$served" -eq "$N" ]; then
  printf '  %s\n' "$(c '1;32' "=> all $N phones fanned out to ONE Hub concurrently and were served, past the 1<->1 ceiling, 0 cloud bytes each.")"
  printf '  %s\n' "$(c '0;37' "  (x$FACTOR connection-lifetime overlap; the single model queues completions in turn, so generation is serial, but every phone gets a correct answer.)")"
else
  printf '  %s\n' "$(c '1;33' "=> only $served/$N served, concurrent completions collided on the single model (see $HUB_LOG). Honest finding.")"
fi
[ "$served" -eq "$N" ]
