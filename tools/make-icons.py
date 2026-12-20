#!/usr/bin/env python3
"""Developer tool: draws the extension icons (a fan of poster cards in rainbow colours). Needs Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw

COLOURS = ["#ff5d5d", "#ffb13d", "#f3e84a", "#55d17a", "#45b9e8", "#7a6cf0"]
out = Path(__file__).resolve().parent.parent / "icons"
out.mkdir(exist_ok=True)
S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle((0, 0, S - 1, S - 1), radius=220, fill="#17181c")
n, gap, top, bottom, left, right = len(COLOURS), 26, 190, S - 190, 150, S - 150
w = (right - left - gap * (n - 1)) / n
for i, c in enumerate(COLOURS):
    x = left + i * (w + gap)
    lift = (i - (n - 1) / 2) ** 2 * 14  # slight arc
    d.rounded_rectangle((x, top + lift, x + w, bottom - lift), radius=34, fill=c)
for size in (16, 32, 48, 128):
    img.resize((size, size), Image.LANCZOS).save(out / f"icon-{size}.png")
print("icons written to", out)
