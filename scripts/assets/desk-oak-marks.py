"""Hand-placed knot and crack mask for the desk top (x -0.15..1.60, y -0.30..0.30). R = knot core, G = knot halo, B = cracks."""
import math, os, numpy as np
from PIL import Image, ImageFilter
X0, X1, Y0, Y1 = -0.15, 1.60, -0.30, 0.30
W, H = 2048, 702                       # ~0.85 mm per pixel
xs = X0 + (np.arange(W) + 0.5) / W * (X1 - X0)
ys = Y1 - (np.arange(H) + 0.5) / H * (Y1 - Y0)  # image row 0 is the back edge (V up = +y)
X, Y = np.meshgrid(xs, ys)
rng = np.random.default_rng(7)
R = np.zeros((H, W)); G = np.zeros((H, W)); B = np.zeros((H, W))
# (x, y, length along grain, width, tilt deg) in metres: front-left corner pair, under the tablet, mid back, right front
KNOTS = [(0.02, -0.21, 0.030, 0.012, 4), (0.24, -0.255, 0.022, 0.010, -3), (0.47, -0.25, 0.026, 0.011, 2),
         (0.10, 0.19, 0.020, 0.009, -5), (0.62, 0.05, 0.016, 0.008, 3), (1.16, -0.03, 0.024, 0.010, -2),
         (1.27, -0.275, 0.030, 0.012, 5), (1.48, 0.17, 0.020, 0.009, 0)]
for x, y, l, w, t in KNOTS:
    a = math.radians(t); dx, dy = X - x, Y - y
    u = (dx * math.cos(a) + dy * math.sin(a)) / l; v = (-dx * math.sin(a) + dy * math.cos(a)) / w
    wob = 1 + 0.12 * np.sin(np.arctan2(v, u) * 3 + x * 40)          # not a perfect ellipse
    r = np.sqrt(u * u + v * v) / wob
    R = np.maximum(R, np.clip((1.0 - r) / 0.25, 0, 1))                # dark core, soft rim
    G = np.maximum(G, np.clip((2.6 - r) / 1.6, 0, 1) ** 1.5)          # darker grain swirl around it
# cracks: short tapered checks along the grain, near knots and the front edge
CRACKS = [(0.05, -0.215, 0.06), (0.27, -0.29, 0.05), (1.22, -0.28, 0.07), (0.50, -0.245, 0.04), (1.50, 0.172, 0.04), (-0.10, -0.12, 0.05)]
for x, y, l in CRACKS:
    s = (X - x) / l
    along = np.clip(1 - np.abs(s * 2 - 1), 0, 1) * (s > 0) * (s < 1)  # taper at both ends
    wiggle = y + 0.0012 * np.sin(s * 9 + x * 30)
    half = 0.0006 + 0.0006 * along
    B = np.maximum(B, along * np.clip(1 - np.abs(Y - wiggle) / half, 0, 1))
img = np.stack([R, G, B], -1)
out = Image.fromarray((img * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
out.save(os.path.join(os.path.dirname(__file__), "..", "..", "assets-src", "textures", "desk_oak_marks.png"))
print("saved", out.size, "knots", len(KNOTS), "cracks", len(CRACKS))
