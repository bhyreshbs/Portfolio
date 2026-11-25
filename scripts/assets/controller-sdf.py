"""Signed-distance model of the Xbox-style gamepad shell (body, triggers, bumpers).

Runs in local Python (numpy only). Writes one float32 grid per part (+inside, -outside,
metres, clamped to a narrow band) that Blender meshes with its bundled OpenVDB.

Hand frame, millimetres: x = across (+x is the player's right), y = away from the player
(+y is the bumper edge), z = face normal (face top at z = 0, the back is negative).

Usage: python scripts/assets/controller-sdf.py <out_dir>
"""

import json
import os
import sys
from pathlib import Path

import numpy as np

VOX = float(os.environ.get("CTRL_VOX", "0.3"))  # mm (0.5 for quick previews)
BAND = 1.5  # mm
LO = np.array([-80.0, -70.0, -56.0])
HI = np.array([80.0, 50.0, 4.0])

FACE_WARP = 0.0018  # face drops by FACE_WARP * x^2 towards the sides

# Face features (x, y) in mm. Kept in sync with the Blender build script.
LS = (-36.0, 14.0)
RS = (21.0, -12.0)
DP = (-21.0, -12.0)
ABXY_C = (36.0, 14.0)
ABXY_D = 10.5
GUIDE = (0.0, 28.0)
VIEW = (-11.0, 11.0)
MENU = (11.0, 11.0)
SHARE = (0.0, 2.0)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def round_box(px, py, pz, b, r):
    qx, qy, qz = np.abs(px) - b[0], np.abs(py) - b[1], np.abs(pz) - b[2]
    out = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2)
    return out + np.minimum(np.maximum(np.maximum(qx, qy), qz), 0) - r


def round_cone(px, py, pz, a, b, r1, r2):
    a = np.asarray(a, float)
    b = np.asarray(b, float)
    ba = b - a
    l2 = float(ba @ ba)
    rr = r1 - r2
    a2 = l2 - rr * rr
    il2 = 1.0 / l2
    pax, pay, paz = px - a[0], py - a[1], pz - a[2]
    y = pax * ba[0] + pay * ba[1] + paz * ba[2]
    z = y - l2
    cx, cy, cz = pax * l2 - ba[0] * y, pay * l2 - ba[1] * y, paz * l2 - ba[2] * y
    x2 = cx * cx + cy * cy + cz * cz
    y2 = y * y * l2
    z2 = z * z * l2
    k = np.sign(rr) * rr * rr * x2
    d_end = np.sqrt(x2 + z2) * il2 - r2
    d_start = np.sqrt(x2 + y2) * il2 - r1
    d_mid = (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + y * rr) * il2 - r1
    return np.where(np.sign(z) * a2 * z2 > k, d_end, np.where(np.sign(y) * a2 * y2 < k, d_start, d_mid))


def face_z(x):
    return -FACE_WARP * x * x


def hole(px, py, pz, c, r, depth):
    """Vertical blind hole of radius r, floor `depth` below the local face."""
    d_xy = np.sqrt((px - c[0]) ** 2 + (py - c[1]) ** 2) - r
    floor = face_z(c[0]) - depth
    return np.maximum(d_xy, floor - pz)


def round_rect2d(px, py, b, r):
    qx, qy = np.abs(px) - b[0] + r, np.abs(py) - b[1] + r
    return np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2) + np.minimum(np.maximum(qx, qy), 0) - r


def extrude(d2, pz, h, rz):
    """Extrude a 2D distance by half-height h with rounded top and bottom edges of radius rz."""
    qx, qy = d2 + rz, np.abs(pz) - h + rz
    return np.minimum(np.maximum(qx, qy), 0) + np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2) - rz


TOP_ARCH = 0.002  # top edge drops by TOP_ARCH * x^2 towards the corners


def body_raw(px, py, pz):
    """Shell without holes or grooves."""
    zw = pz + FACE_WARP * px * px
    yw = py + TOP_ARCH * px * px
    upper = extrude(round_rect2d(px, yw - 6.0, (54.0, 36.0), 21.0), zw + 14.5, 14.5, 9.0)
    d = upper
    for s in (-1, 1):
        grip = round_cone(px, py, pz, (50.0 * s, -2.0, -26.0), (58.0 * s, -48.0, -33.0), 22.0, 18.5)
        d = smin(d, grip, 15.0)
        # Trigger housing on the back, behind each trigger.
        house = round_box(px - 36.0 * s, py - 22.0, pz + 30.0, (9.0, 9.0, 3.0), 7.0)
        d = smin(d, house, 6.0)
    return d


def body(px, py, pz):
    d0 = body_raw(px, py, pz)
    d = d0

    # Face holes.
    cuts = [
        hole(px, py, pz, LS, 12.0, 6.0),
        hole(px, py, pz, RS, 12.0, 6.0),
        hole(px, py, pz, DP, 13.2, 2.0),
        hole(px, py, pz, GUIDE, 8.4, 3.0),
        hole(px, py, pz, VIEW, 3.6, 2.5),
        hole(px, py, pz, MENU, 3.6, 2.5),
    ]
    cx, cy = ABXY_C
    for dx, dy in ((0, -ABXY_D), (ABXY_D, 0), (-ABXY_D, 0), (0, ABXY_D)):
        cuts.append(hole(px, py, pz, (cx + dx, cy + dy), 5.25, 3.0))
    # Share: pill 7.6 x 4.6 mm.
    sx, sy = SHARE
    pill = round_box(px - sx, py - sy, 0 * pz, (1.5, 0.0, 1.0), 2.3)
    cuts.append(np.maximum(pill, (face_z(sx) - 2.5) - pz))
    for c in cuts:
        d = smax(d, -c, 0.5)

    # Top edge: USB-C slot (8.8 x 3.2) and pair-button hole. Bottom edge: expansion port, 3.5 mm jack.
    usb = np.maximum(round_box(px, 0 * py, pz + 14.5, (2.8, 0.0, 0.0), 1.6), 35.0 - py)
    pair = np.maximum(np.sqrt((px + 11.0) ** 2 + (pz + 14.5) ** 2) - 1.9, 39.5 - py)
    expo = np.maximum(round_box(px + 6.0, 0 * py, pz + 15.0, (6.0, 0.0, 0.6), 1.1), py + 24.0)
    jack = np.maximum(np.sqrt((px - 10.0) ** 2 + (pz + 15.0) ** 2) - 1.8, py + 22.0)
    for c in (usb, pair, expo, jack):
        d = smax(d, -c, 0.3)

    near = -d0 - 0.7  # only cut grooves within 0.7 mm of the surface

    # Faceplate seam: constant height below the (warped) face, dipping along the grips.
    zw = pz + FACE_WARP * px * px
    zs = -8.5 - 0.22 * np.maximum(-py, 0)
    seam = np.maximum(np.abs(zw - zs) - 0.4, near)
    d = np.maximum(d, -seam)

    # Battery door on the back: rounded-rectangle groove + latch recess.
    door2d = round_box(px, py - 3.0, 0 * pz, (25.0, 10.0, 0.0), 5.0)
    back = pz + 22.0  # back side only
    door = np.maximum(np.maximum(np.abs(door2d) - 0.35, near), back)
    d = np.maximum(d, -door)
    latch = np.maximum(np.maximum(round_box(px, py - 17.0, 0 * pz, (3.0, 0.4, 0.0), 1.2), -d0 - 1.2), back)
    d = np.maximum(d, -latch)
    return d


def triggers(px, py, pz):
    """Curved finger paddles under the bumpers; the finger face is concave across x."""
    R, rr = 22.0, 2.6
    qy, qz = py - 19.0, pz + 22.0
    r = np.sqrt(qy * qy + qz * qz)
    a1, a0 = np.radians(12.0), np.radians(-78.0)
    n1 = (-np.sin(a1), np.cos(a1))
    n0 = (np.sin(a0), -np.cos(a0))
    d_wedge = np.maximum(n1[0] * qy + n1[1] * qz, n0[0] * qy + n0[1] * qz) + rr
    out = None
    for s in (-1, 1):
        u = (px - 36.0 * s) / 11.0
        r_out = R + 4.0 + 1.3 * u * u - 0.65  # outer (finger) face dished across the width
        d_ann = np.maximum((R - 4.0) - r, r - r_out) + rr
        d_x = np.abs(px - 36.0 * s) - (11.0 - rr)
        q = np.stack([d_ann, d_wedge, d_x])
        d = np.sqrt((np.maximum(q, 0) ** 2).sum(0)) + np.minimum(q.max(0), 0) - rr
        out = d if out is None else np.minimum(out, d)
    return out


def bumpers(px, py, pz):
    """Rounded bar wrapped around each top corner, 3.2 mm proud of the shell, 9 mm tall."""
    db = body_raw(px, py, pz)
    rb = 1.4
    qr = np.abs(db - 1.85) - 1.55 + rb
    qz = np.abs(pz + 13.5) - 4.5 + rb
    sect = np.sqrt(np.maximum(qr, 0) ** 2 + np.maximum(qz, 0) ** 2) + np.minimum(np.maximum(qr, qz), 0) - rb
    top = 24.0 - (py + TOP_ARCH * px * px)
    side = 17.0 - np.abs(px)
    return smax(sect, smax(top, side, 3.0), 2.0)


def run(out_dir: Path):
    out_dir.mkdir(parents=True, exist_ok=True)
    n = np.ceil((HI - LO) / VOX).astype(int) + 1
    xs = LO[0] + np.arange(n[0]) * VOX
    ys = LO[1] + np.arange(n[1]) * VOX
    zs = LO[2] + np.arange(n[2]) * VOX
    parts = {"body": body, "triggers": triggers, "bumpers": bumpers}
    only = os.environ.get("CTRL_PARTS")
    if only:
        parts = {k: v for k, v in parts.items() if k in only.split(",")}
    meta = {"voxel_mm": VOX, "origin_mm": LO.tolist(), "shape": n.tolist(), "files": {}}
    for name, fn in parts.items():
        grid = np.empty(n, np.float32)
        step = 24
        for i in range(0, n[0], step):
            px = xs[i : i + step, None, None]
            py = ys[None, :, None]
            pz = zs[None, None, :]
            px, py, pz = np.broadcast_arrays(px, py, pz)
            grid[i : i + step] = fn(px, py, pz)
        inside = np.clip(-grid, -BAND, BAND) * 0.001  # metres, + inside
        path = out_dir / f"ctrl_{name}.npy"
        np.save(path, inside.astype(np.float32))
        meta["files"][name] = str(path)
        print(name, "inside voxels", int((grid < 0).sum()))
    (out_dir / "ctrl_meta.json").write_text(json.dumps(meta, indent=2))
    print("shape", n.tolist())


if __name__ == "__main__":
    run(Path(sys.argv[1]))
