#!/usr/bin/env python3
"""Developer tool: draws a contact sheet (PNG) for an order written by tools/compare.mjs.

Usage: sheet.py <order.json> <out.png> [columns]
"""
import json, sys
from PIL import Image

order = json.load(open(sys.argv[1]))
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 32
W, H, G, S = 60, 90, 3, 6
rows = -(-len(order) // cols)
sheet = Image.new("RGB", (cols * (W + G) + G, rows * (H + S + G) + G), (16, 17, 20))
for i, o in enumerate(order):
    x, y = G + (i % cols) * (W + G), G + (i // cols) * (H + S + G)
    if o.get("file"):
        sheet.paste(Image.open(o["file"]).convert("RGB").resize((W, H)), (x, y))
    if o.get("swatch"):
        sheet.paste(Image.new("RGB", (W, S), o["swatch"]), (x, y + H))
sheet.save(sys.argv[2])
print(sys.argv[2])
