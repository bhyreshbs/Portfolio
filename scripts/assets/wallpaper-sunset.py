"""Sunset wallpaper from Reference.jpg: navy sky to peach, a pale half-set sun, five layered ridges.
Writes assets-src/textures/wallpaper_sunset.png (2560x1440). Colours were sampled from the reference."""
import math, os
import numpy as np
from PIL import Image, ImageFilter

W, H = 2560, 1440
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "assets-src", "textures", "wallpaper_sunset.png")
hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)

# sky: vertical gradient (stops are fractions of the height from the top)
stops = [(0.00, "#1A3060"), (0.24, "#2C4676"), (0.41, "#86708A"), (0.54, "#D08C7C"), (0.67, "#E8A282"), (0.78, "#EFB68E")]
y = np.linspace(0, 1, H)
sky = np.zeros((H, 3))
for c in range(3):
    sky[:, c] = np.interp(y, [s for s, _ in stops], [hexc(h)[c] for _, h in stops])
img = np.repeat(sky[:, None, :], W, axis=1)

# warm glow around the sun
SX, SY, SR = 0.47 * W, 0.735 * H, 0.074 * W
yy, xx = np.mgrid[0:H, 0:W]
d = np.hypot((xx - SX) / 1.6, yy - SY)
glow = np.exp(-(d / (0.24 * W)) ** 2)
img = img * (1 - 0.72 * glow[..., None]) + hexc("#F8D6A4") * 0.72 * glow[..., None]
# sun disc with a soft edge
disc = np.clip((SR - np.hypot(xx - SX, yy - SY)) / 3.0, 0, 1)
img = img * (1 - disc[..., None]) + hexc("#EDE3C6") * disc[..., None]

# ridges, back to front: (base height from top, amplitude, colour, seed)
def ridge(base, amp, seed, freq=1.0):
    r = np.random.default_rng(seed); x = np.linspace(0, 1, W); h = np.zeros(W)
    for k, a in [(1.3, 1.0), (2.7, 0.55), (5.9, 0.25), (13.0, 0.08), (29.0, 0.03)]:
        h += a * np.sin(2 * math.pi * (k * freq * x + r.random())) * (0.7 + 0.6 * r.random())
    return (base - amp * h / 1.9) * H
RIDGES = [(0.735, 0.075, "#5E3E44", 3, 1.3), (0.785, 0.07, "#4A2F37", 11, 1.0), (0.835, 0.06, "#352633", 5, 1.4),
          (0.885, 0.055, "#22202E", 21, 1.1), (0.945, 0.05, "#1A1A28", 8, 1.2)]
for base, amp, col, seed, *f in RIDGES:
    top = ridge(base, amp, seed, *(f or [1.0]))
    mask = (yy >= top[None, :]).astype(float)
    img = img * (1 - mask[..., None]) + hexc(col) * mask[..., None]

out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))
out.save(OUT, optimize=True)
print("saved", os.path.normpath(OUT), out.size)
