#!/usr/bin/env python3
"""Developer tool: turns the poster cache of boxdsort.py into pixel data for tools/compare.mjs.

Usage: dump-posters.py <list.csv> <boxdsort-cache dir> <out.json>
Needs Pillow. Mirrors what src/background.js does: cut 4 % off each side, scale to 40x60.
"""
import base64, csv, hashlib, json, sys
from pathlib import Path
from PIL import Image

src, cache, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
rows = list(csv.reader(open(src, newline="", encoding="utf-8-sig")))
start = next(i for i, r in enumerate(rows) if "URL" in r and "Year" in r)
head = rows[start]
items = []
for r in rows[start + 1:]:
    if not any(r):
        continue
    d = dict(zip(head, r))
    f = cache / "posters" / (hashlib.sha1(d["URL"].encode()).hexdigest()[:16] + ".jpg")
    item = {"id": d["URL"], "title": d["Name"], "year": d["Year"], "file": str(f) if f.exists() else None, "rgb": None}
    if f.exists():
        im = Image.open(f).convert("RGB")
        w, h = im.size
        mx, my = round(w * 0.04), round(h * 0.04)
        im = im.crop((mx, my, w - mx, h - my)).resize((40, 60), Image.BILINEAR)
        item["rgb"] = base64.b64encode(im.tobytes()).decode()
    items.append(item)
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(items))
print(f"{len(items)} films, {sum(1 for i in items if i['rgb'])} with poster -> {out}")
