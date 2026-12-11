"""Draw the framed print that leans on the room's floating shelf (room-walls.py maps it inside the mat).

  py scripts/assets/room-art.py

Writes assets-src/textures/room_art.png (1200 x 1600, portrait 3:4): a quiet abstract print on warm paper,
a slate disc over a sand arch with one fine ink line, with paper grain and a little ink texture, so it reads as
a real giclee print under glass and not a flat graphic. Needs Pillow and numpy."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "assets-src", "textures", "room_art.png")
W, H = 1200, 1600
SS = 2  # supersample for clean edges
rng = np.random.default_rng(7)

PAPER = (232, 226, 213)
SAND = (196, 178, 150)
SLATE = (47, 61, 76)
INK = (28, 28, 30)
SAGE = (124, 138, 118)

img = Image.new("RGB", (W * SS, H * SS), PAPER)
d = ImageDraw.Draw(img)
s = lambda v: int(round(v * SS))

# sand arch rising from the lower third
ax0, ax1, abase = 250, 950, 1240
d.rectangle([s(ax0), s(820), s(ax1), s(abase)], fill=SAND)
d.pieslice([s(ax0), s(820 - (ax1 - ax0) / 2), s(ax1), s(820 + (ax1 - ax0) / 2)], 180, 360, fill=SAND)
# slate disc, off centre, overlapping the arch's shoulder
cx, cy, r = 720, 610, 250
d.ellipse([s(cx - r), s(cy - r), s(cx + r), s(cy + r)], fill=SLATE)
# small sage dot and a fine ink horizon
d.ellipse([s(330 - 38), s(520 - 38), s(330 + 38), s(520 + 38)], fill=SAGE)
d.rectangle([s(170), s(1240), s(1030), s(1240) + 3 * SS], fill=INK)

img = img.resize((W, H), Image.LANCZOS)
a = np.asarray(img).astype(np.float32)

# ink texture: pigment areas are slightly mottled (lower frequency), paper has fine fibre grain
low = Image.fromarray((rng.random((H // 8, W // 8)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)
low = np.asarray(low.filter(ImageFilter.GaussianBlur(6))).astype(np.float32) / 255.0 - 0.5
fine = rng.normal(0, 1, (H, W)).astype(np.float32)
fine = np.asarray(Image.fromarray(((fine * 18) + 128).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))).astype(np.float32) / 255.0 - 0.5
fibre = rng.normal(0, 1, (H, W // 3)).astype(np.float32)  # short horizontal fibres
fibre = np.asarray(Image.fromarray(((fibre * 30) + 128).clip(0, 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)).astype(np.float32) / 255.0 - 0.5

paper = (np.abs(a - np.array(PAPER, np.float32)).sum(axis=2) < 6)[..., None]
a = a * (1 + np.where(paper, 0.0, 1.0) * low[..., None] * 0.07)
a = a + fine[..., None] * 9 + fibre[..., None] * np.where(paper, 6.0, 3.0)
# a soft tone fall-off toward the edges, as a print reads under glass
yy, xx = np.mgrid[0:H, 0:W]
v = (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2)
a = a * (1 - 0.035 * v)[..., None]

Image.fromarray(a.clip(0, 255).astype(np.uint8)).save(OUT, optimize=True)
print("ART| wrote", OUT)
