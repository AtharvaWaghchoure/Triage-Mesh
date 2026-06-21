#!/usr/bin/env bash
set -euo pipefail
OUT="${1:-demo/sample-consult.wav}"
TXT="demo/sample-consult.txt"
SPOKEN="$(sed -E 's/^(Clinician|Patient):[[:space:]]*//' "$TXT" | tr '\n' ' ')"
TMP="$(mktemp --suffix=.wav)"
trap 'rm -f "$TMP"' EXIT
espeak -s 150 -w "$TMP" "$SPOKEN"
ffmpeg -y -loglevel error -i "$TMP" -ar 16000 -ac 1 "$OUT"
echo "wrote $OUT ($(du -h "$OUT" | cut -f1), 16 kHz mono)"
