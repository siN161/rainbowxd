#!/usr/bin/env python3
"""Developer tool: draws docs/img/preview.png, the illustration in the README.

The posters are made-up placeholders (a coloured card with a title bar), never real film
posters. They are sorted by the real sorting code with its default settings, so the
picture shows what the extension does.

Usage: make-preview.py            (needs Pillow and node; run from anywhere)
"""
import base64, json, math, random, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
COLS, W, H, GAP, PAD = 20, 60, 90, 8, 22
random.seed(7)


def oklch(L, C, h):
    """OKLCH -> sRGB bytes, chroma reduced until the colour fits into sRGB."""
    while True:
        a, b = C * math.cos(math.radians(h)), C * math.sin(math.radians(h))
        l, m, s = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, \
                  (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
        rgb = (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
               -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
               -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
        if all(-0.001 <= v <= 1.001 for v in rgb) or C < 0.005:
            return tuple(round(255 * (12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055))
                         for v in (min(1, max(0, v)) for v in rgb))
        C *= 0.95


def card(main, bar, top=0.10):
    """A placeholder poster: one colour, a lighter top, and a bar where a title would be."""
    im = Image.new("RGB", (W * 4, H * 4), main)
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, W * 4, H * 1.4), fill=tuple(min(255, round(c + (255 - c) * top)) for c in main))
    d.rounded_rectangle((W * 0.6, H * 2.9, W * 3.4, H * 3.3), radius=10, fill=bar)
    return im.resize((W, H), Image.LANCZOS)


cards = []
# Colours: all around the colour wheel, each hue from light to dark.
for hue in range(0, 360, 9):
    for _ in range(4):
        L = random.uniform(0.42, 0.86)
        main = oklch(L, random.uniform(0.13, 0.22), hue + random.uniform(-4, 4))
        cards.append(card(main, (245, 245, 245) if L < 0.68 else (30, 30, 34)))
# White, grey and black posters; some carry a coloured title bar as accent.
for i in range(20):
    v = random.randint(238, 252)
    cards.append(card((v, v, v), oklch(0.6, 0.2, i * 36) if i % 2 else (40, 40, 44)))
for i in range(20):
    v = random.randint(6, 14)
    # Plain black cards get a dim bar: a white one would make the sorting file them under grey.
    cards.append(card((v, v, v + 2), oklch(0.7, 0.18, i * 36 + 18) if i % 2 else (70, 70, 74), top=0.03))
random.shuffle(cards)

with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    posters = []
    for i, im in enumerate(cards):
        mx, my = round(W * 0.04), round(H * 0.04)
        small = im.crop((mx, my, W - mx, H - my)).resize((40, 60), Image.BILINEAR)
        posters.append({"id": str(i), "title": "", "file": None, "rgb": base64.b64encode(small.tobytes()).decode()})
    (tmp / "posters.json").write_text(json.dumps(posters))
    report = subprocess.run(["node", str(ROOT / "tools" / "compare.mjs"), str(tmp / "posters.json"), str(tmp / "order.json")],
                            check=True, capture_output=True, text=True).stdout
    order = [int(o["id"]) for o in json.loads((tmp / "order.json").read_text())]

rows = -(-len(order) // COLS)
sheet = Image.new("RGB", (2 * PAD + COLS * W + (COLS - 1) * GAP, 2 * PAD + rows * H + (rows - 1) * GAP), (20, 24, 28))
mask = Image.new("L", (W * 4, H * 4), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, W * 4 - 1, H * 4 - 1), radius=16, fill=255)
mask = mask.resize((W, H), Image.LANCZOS)
for n, i in enumerate(order):
    sheet.paste(cards[i], (PAD + (n % COLS) * (W + GAP), PAD + (n // COLS) * (H + GAP)), mask)
out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "docs" / "img" / "preview.png"
sheet.save(out)
print(report.strip(), "->", out)
