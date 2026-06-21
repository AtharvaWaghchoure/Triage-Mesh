#!/usr/bin/env python3
"""Render a synthetic clinic triage label (PHI + clinical text) to a PNG for the OCR demo.
Everything here is FABRICATED — no real patient data (hard rule, see DISCLAIMER.md).
    python3 demo/make-sample-label.py [out.png]
"""
import sys
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else "demo/sample-label.png"
LINES = [
    "CITY CLINIC  --  TRIAGE INTAKE LABEL",
    "Patient: John Doe        MRN: 88213",
    "DOB: 03/14/1972          Tel: 555-123-4567",
    "----------------------------------------",
    "52yo male",
    "c/o chest pain radiating to left arm,",
    "sweating, shortness of breath.",
    "HR 104     BP 150/95",
    "Meds: warfarin, aspirin",
    "Hx: hypertension       NKDA",
]

FONT_CANDIDATES = [
    "/usr/share/fonts/Adwaita/AdwaitaMono-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
    "/usr/share/fonts/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
]
def load_font(size):
    for p in FONT_CANDIDATES:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()

SIZE, PAD, LH = 30, 36, 46
font = load_font(SIZE)
W = 1040
H = PAD * 2 + LH * len(LINES)
img = Image.new("RGB", (W, H), "white")
d = ImageDraw.Draw(img)
for i, line in enumerate(LINES):
    d.text((PAD, PAD + i * LH), line, fill="black", font=font)
img.save(OUT)
print(f"wrote {OUT} ({W}x{H})")
