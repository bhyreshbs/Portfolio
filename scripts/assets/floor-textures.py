"""Room upgrade (2026-12): draws the smoked-oak herringbone floor and the wool rug's weave as images.

  py -I scripts/assets/floor-textures.py

Needs numpy, opencv-python and Pillow. Writes assets-src/textures/floor_herringbone/ (albedo, roughness, height) and
assets-src/textures/rug_wool/ (albedo, height); room-floor.py maps them in Blender.

Floor: one non-repeating image over the whole floor (world x -0.72..4.0, y -3.5..0.346 m at 1.25 mm/px), so no
board repeats. Boards are 90 x 540 mm, laid in herringbone at 45 degrees with the arrows running toward the back
wall and one arrow line on the desk's centre. Every board is cut from its own random patch of the oak veneer scan
(sometimes end-flipped), fumed (smoked) to a deep brown, with its own tone and a slow tone drift along its length;
a few boards are sorted darker or lighter, as in a real batch. Edges get a 1 mm micro-bevel and a hairline joint.
Oiled finish: matte, rougher in the open pores of the grain.

Rug: 2.3 x 1.6 m at 1 mm/px. Charcoal heathered wool, a fine olive lattice with a small diamond in each cell (echoing the wall),
an oat pinstripe inside a darker border band. Hand-woven tells: rows of knots, slightly wobbly lines and faint
horizontal abrash bands (yarn dye lots)."""
import os, numpy as np, cv2
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEX = os.path.join(ROOT, "assets-src", "textures")
rng = np.random.default_rng(1211)


def lin(c):
    c = np.asarray(c, np.float32) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb8(x):
    x = np.clip(x, 0, 1)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
    return (np.clip(s, 0, 1) * 255 + 0.5).astype(np.uint8)


def value_noise(h, w, cell, octaves=4, gain=0.5, seed=0):
    """Smooth multi-octave noise in about [-1, 1]: random grids upsampled with bicubic filtering."""
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32); amp, tot = 1.0, 0.0
    for _ in range(octaves):
        gh, gw = max(2, int(h / cell) + 3), max(2, int(w / cell) + 3)
        g = r.standard_normal((gh, gw)).astype(np.float32)
        up = cv2.resize(g, (int(gw * cell), int(gh * cell)), interpolation=cv2.INTER_CUBIC)
        oy, ox = r.integers(0, max(1, up.shape[0] - h)), r.integers(0, max(1, up.shape[1] - w))
        out += amp * up[oy:oy + h, ox:ox + w]; tot += amp
        amp *= gain; cell /= 2.0
        if cell < 1.5:
            break
    return out / tot / 0.9


def hashf(ids, salt):
    """Per-board uniform floats in [0, 1) from integer ids."""
    x = (ids.astype(np.uint64) * np.uint64(2654435761) + np.uint64(salt * 40503 + 977)) & np.uint64(0xFFFFFFFF)
    x ^= x >> np.uint64(15); x = (x * np.uint64(2246822519)) & np.uint64(0xFFFFFFFF); x ^= x >> np.uint64(13)
    return (x & np.uint64(0xFFFFFF)).astype(np.float32) / float(0x1000000)


# ================================================================ floor
FX0, FX1, FY0, FY1 = -0.72, 4.0, -3.5, 0.346
PX = 0.00125                                  # metres per pixel
BW, N = 0.090, 6                              # board width (m), length = N * width
ARROW_X = 0.725                               # one arrow line on the desk's centre
BEVEL = 1.0                                   # mm

oak = cv2.imread(os.path.join(TEX, "oak_veneer_01", "oak_veneer_01_diff_2k.jpg"), cv2.IMREAD_COLOR)[:, :, ::-1]
oak_l = (oak.astype(np.float32) @ np.array([0.2126, 0.7152, 0.0722], np.float32))
oak_rough = cv2.imread(os.path.join(TEX, "oak_veneer_01", "oak_veneer_01_rough_2k.jpg"), cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255
SRC_PX_MM = oak.shape[0] / 1000.0             # the scan covers about 1 m
oak_l = (oak_l - oak_l.mean()) / oak_l.std()  # grain signal, ~N(0, 1)
oak_r = (oak_rough - oak_rough.mean()) / oak_rough.std()

SMOKED = lin((80, 61, 48))                    # fumed oak body colour
W = int(round((FX1 - FX0) / PX)); H = int(round((FY1 - FY0) / PX))


def herringbone(u, v):
    """Board lookup in board units (width 1, length N). Lattice t1 = (1, 1), t2 = (N, -N), two boards per cell:
    H_k = [k, k+N] x [k, k+1] and V_k = [k+N, k+N+1] x [k+1-N, k+1]. Returns ids, along (0..N), across (0..1)."""
    ids = np.full(u.shape, -1, np.int64); along = np.zeros_like(u); across = np.zeros_like(u)
    b0 = np.floor((u - v) / (2 * N))
    for db in (-1, 0, 1, 2):
        b = b0 + db
        uu, vv = u - b * N, v + b * N
        k = np.floor(vv)
        m = (ids < 0) & (uu >= k) & (uu < k + N)
        ids[m] = ((k[m].astype(np.int64) + 50000) * 2 + 0) * 100000 + (b[m].astype(np.int64) + 50000)
        along[m] = uu[m] - k[m]; across[m] = vv[m] - k[m]
        kv = np.floor(uu) - N
        m = (ids < 0) & (vv >= kv + 1 - N) & (vv < kv + 1)
        ids[m] = ((kv[m].astype(np.int64) + 50000) * 2 + 1) * 100000 + (b[m].astype(np.int64) + 50000)
        along[m] = vv[m] - (kv[m] + 1 - N); across[m] = uu[m] - (kv[m] + N)
    assert (ids >= 0).all(), "herringbone lookup left gaps"
    return ids, along, across


def floor():
    alb = np.zeros((H, W, 3), np.uint8); rough = np.zeros((H, W), np.uint8); height = np.zeros((H, W), np.uint16)
    c45 = np.float32(np.sqrt(0.5))
    L_mm, W_mm = BW * N * 1000, BW * 1000
    max_ox = oak.shape[1] - W_mm * SRC_PX_MM - 2; max_oy = oak.shape[0] - L_mm * SRC_PX_MM - 2
    big = value_noise(H, W, 900, 3, seed=5) * 0.04     # very slow room-scale wear/sun variation
    xs = FX0 + (np.arange(W, dtype=np.float32) + 0.5) * PX
    for r0 in range(0, H, 384):
        r1 = min(H, r0 + 384)
        ys = FY1 - (np.arange(r0, r1, dtype=np.float32) + 0.5) * PX
        X, Y = np.meshgrid(xs - ARROW_X, ys)
        u = (c45 * X + c45 * Y) / BW; v = (-c45 * X + c45 * Y) / BW
        ids, along, across = herringbone(u, v)
        a_mm, c_mm = along * W_mm, across * W_mm
        flip = hashf(ids, 1) < 0.5
        a_src = np.where(flip, L_mm - a_mm, a_mm)
        mx = (hashf(ids, 2) * max_ox + c_mm * SRC_PX_MM).astype(np.float32)
        my = (hashf(ids, 3) * max_oy + a_src * SRC_PX_MM).astype(np.float32)
        g = cv2.remap(oak_l, mx, my, cv2.INTER_LINEAR)
        gr = cv2.remap(oak_r, mx, my, cv2.INTER_LINEAR)
        # board tone: +/-14 %, a few sorted darker or lighter, warmth jitter, a slow drift along the board
        tone = 0.86 + 0.28 * hashf(ids, 4)
        odd = hashf(ids, 5)
        tone = np.where(odd < 0.07, tone * 0.78, np.where(odd > 0.95, tone * 1.18, tone))
        drift = 1 + 0.07 * (hashf(ids, 6) - 0.5) * (2 * along / N - 1)
        warm = 0.96 + 0.08 * hashf(ids, 7)
        contrast = 0.20 + 0.10 * hashf(ids, 8)
        k = tone * drift * (1 + contrast * g) * (1 + big[r0:r1])
        col = np.stack([SMOKED[0] * k * warm, SMOKED[1] * k, SMOKED[2] * k * (2 - warm)], -1)
        # micro-bevel and hairline joint
        d = np.minimum(np.minimum(a_mm, L_mm - a_mm), np.minimum(c_mm, W_mm - c_mm))
        bev = np.clip(d / BEVEL, 0, 1)
        shade = 0.30 + 0.70 * (bev ** 0.6)
        col *= shade[..., None]
        alb[r0 - 0:r1 - 0] = to_srgb8(col)
        rr = 0.56 + 0.07 * np.clip(gr, -2, 2) + 0.04 * (hashf(ids, 9) - 0.5) + 0.25 * (1 - bev)
        rough[r0:r1] = (np.clip(rr, 0, 1) * 255 + 0.5).astype(np.uint8)
        ht = 0.82 * bev ** 0.8 + 0.18 * (0.5 - 0.12 * np.clip(g, -2.5, 2.5) * (g < -0.4))   # pores sit lower
        height[r0:r1] = (np.clip(ht, 0, 1) * 65535).astype(np.uint16)
        print(f"floor rows {r1}/{H}", flush=True)
    out = os.path.join(TEX, "floor_herringbone"); os.makedirs(out, exist_ok=True)
    Image.fromarray(alb).save(os.path.join(out, "floor_herringbone_albedo.jpg"), quality=92, subsampling=0)
    Image.fromarray(rough).save(os.path.join(out, "floor_herringbone_rough.jpg"), quality=90)
    cv2.imwrite(os.path.join(out, "floor_herringbone_height.png"), height)
    print("floor", W, "x", H, "->", out)


# ================================================================ rug
RW, RH = 2.30, 1.60
RPX = 0.001


def rug():
    w, h = int(RW / RPX), int(RH / RPX)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    x_mm, y_mm = xx * RPX * 1000, yy * RPX * 1000
    edge = np.minimum(np.minimum(x_mm, RW * 1000 - x_mm), np.minimum(y_mm, RH * 1000 - y_mm))

    # yarn: heathered fibre speckle, rows of knots (3 mm), faint abrash bands across the width
    fibre = value_noise(h, w, 2.0, 2, seed=11)
    heather = value_noise(h, w, 9.0, 3, seed=12)
    knots = 0.5 + 0.5 * np.cos(2 * np.pi * y_mm / 3.0) * np.cos(2 * np.pi * x_mm / 3.2 + 0.6 * np.sin(y_mm / 7))
    abrash = value_noise(h, 1, 140.0, 2, seed=13)[:, :1] * np.ones((1, w), np.float32)
    wob = value_noise(h, w, 60.0, 2, seed=14) * 1.6     # mm of hand-woven wobble on the lines

    CHAR, CHAR_D = lin((40, 40, 39)), lin((31, 31, 30))
    OLIVE, OAT = lin((56, 66, 48)), lin((150, 143, 126))
    col = np.ones((h, w, 3), np.float32) * CHAR

    # olive lattice of diamonds (240 mm cells), 5 mm lines, a small solid diamond in every cell, inside the border
    p, lw = 240.0, 5.0
    cx, cy = x_mm - RW * 500, y_mm - RH * 500
    da = np.abs(((cx + cy) + wob) % p - p / 2); db = np.abs(((cx - cy) + wob) % p - p / 2)
    line = np.clip((lw / 2 - np.minimum(p / 2 - da, p / 2 - db) * 0.7071) / 1.2 + 0.5, 0, 1)
    dot = np.clip((9.0 - np.hypot(da - p / 2, db - p / 2) * 0.7071) / 1.5, 0, 1)   # knot of colour at crossings
    field = edge > 110 + wob
    cen = np.clip((13.0 - np.maximum(da, db) * 0.7071) / 1.2 + 0.5, 0, 1)   # diamond at each cell centre
    pat = np.maximum(np.maximum(line, dot), cen) * field
    col = col * (1 - pat[..., None]) + OLIVE * pat[..., None]

    # border: darker band (to 100 mm), an oat pinstripe at 80..88 mm
    band = (edge <= 100 + wob)
    col = np.where(band[..., None], CHAR_D, col)
    stripe = np.clip(np.minimum(edge + wob - 80, 88 - edge - wob) / 1.0 + 0.5, 0, 1)
    col = col * (1 - stripe[..., None]) + OAT * stripe[..., None]

    k = 1 + 0.10 * fibre + 0.07 * heather + 0.05 * (knots - 0.5) + 0.03 * abrash
    col = col * k[..., None]
    out = os.path.join(TEX, "rug_wool"); os.makedirs(out, exist_ok=True)
    Image.fromarray(to_srgb8(col)).save(os.path.join(out, "rug_wool_albedo.jpg"), quality=92, subsampling=0)
    ht = np.clip(0.5 + 0.22 * fibre + 0.18 * (knots - 0.5) + 0.1 * heather, 0, 1)
    cv2.imwrite(os.path.join(out, "rug_wool_height.png"), (ht * 65535).astype(np.uint16))
    print("rug", w, "x", h, "->", out)


if __name__ == "__main__":
    floor()
    rug()
