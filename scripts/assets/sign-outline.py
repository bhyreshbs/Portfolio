"""Outline of the logo mark for the wall sign above the monitor (local Python + Pillow + numpy + OpenCV, not Blender).

  py -I scripts/assets/sign-outline.py [--debug <png>]

Reads public/media/logo.png (404 x 316, the site's "b" mark) and writes assets-src/blender/workbench/sign-outline.json,
which room-sign.py extrudes into the steel sign:
  plate   the mark's silhouette: closed rings (outer outlines and holes), for the laser-cut plate
  facets  the mark's grey facets (the shaded notch on the stem and the play triangle), inset from the plate's edge,
          for the satin black inlays
  outline the silhouette grown by STROKE, for the white layer behind the plate that rims it (pieces and holes alike)
Units: the mark's height is 1, x runs right from its centre line, y runs up from its foot.

The source is small, so the outline is traced from a smooth upscale (bicubic, blurred, cut at half alpha) at TRACE_H
px tall: the pixel steps don't show as wobbles on a 28 cm sign. Each ring is smoothed along its length and simplified
to within EPS px.
"""
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageChops, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'public', 'media', 'logo.png')
OUT = os.path.join(ROOT, 'assets-src', 'blender', 'workbench', 'sign-outline.json')
TRACE_H = 3000        # traced height of the mark, px
PAD = 60              # px of clear border around the mark while tracing
GREY_CUT = 234        # ink shade below this is a facet (source inks: 255 white, ~209 grey)
FACET_INSET = 0.0045  # facet inlays stop this far (share of the height) inside the plate's outline: ~1.3 mm on 28 cm
STROKE = 0.0125       # white rim (share of the height): 3.5 mm on 28 cm. The two pieces are 9.3 mm apart at the
                      # narrowest (14 mm mostly), so this leaves every gap open; 5 mm would join them
SMOOTH = 7            # moving-average window along each ring, px
EPS = 1.0             # simplification tolerance, px (~0.09 mm on 28 cm)


def rings(mask, min_area):
    """Closed rings of a 0/1 mask, smoothed and simplified; outer outlines and holes alike."""
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = []
    for c in cs:
        if abs(cv2.contourArea(c)) < min_area:
            continue
        p = c[:, 0, :].astype(np.float64)
        k = SMOOTH
        ext = np.concatenate([p[-k:], p, p[:k]])
        ker = np.ones(k) / k
        sm = np.stack([np.convolve(ext[:, i], ker, mode='same')[k:-k] for i in range(2)], 1)
        ap = cv2.approxPolyDP(sm.astype(np.float32).reshape(-1, 1, 2), EPS, True)[:, 0, :]
        out.append(ap.astype(np.float64))
    return out


def main():
    src = Image.open(SRC).convert('RGBA')
    crop = src.crop(src.getchannel('A').getbbox())
    w, h = crop.size
    scale = TRACE_H / h
    W, H = round(w * scale) + 2 * PAD, TRACE_H + 2 * PAD
    big = lambda ch: ch.resize((round(w * scale), TRACE_H), Image.BICUBIC)
    blur = ImageFilter.GaussianBlur(scale * 0.45)

    a8 = crop.getchannel('A')
    alpha = Image.new('L', (W, H), 0)
    alpha.paste(big(a8), (PAD, PAD))
    alpha = np.asarray(alpha.filter(blur), np.float32)
    mask = alpha >= 128

    # ink shade, premultiplied so the edge pixels don't read as grey
    pre = Image.new('L', (W, H), 0)
    pre.paste(big(ImageChops.multiply(crop.convert('L'), a8)), (PAD, PAD))
    pre = np.asarray(pre.filter(blur), np.float32)
    shade = 255.0 * pre / np.maximum(alpha, 1.0)
    grey = (shade < GREY_CUT) & mask
    r = max(1, round(TRACE_H * 0.004))
    disk = lambda rr: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rr + 1, 2 * rr + 1))
    grey = cv2.morphologyEx(grey.astype(np.uint8), cv2.MORPH_OPEN, disk(r)).astype(bool)
    inner = cv2.erode(mask.astype(np.uint8), disk(round(TRACE_H * FACET_INSET))).astype(bool)
    facets = grey & inner
    grown = cv2.dilate(mask.astype(np.uint8), disk(round(TRACE_H * STROKE))).astype(bool)

    area = mask.sum()
    plate_r = rings(mask, area * 0.0005)
    facet_r = rings(facets, area * 0.002)
    outline_r = rings(grown, area * 0.0005)
    ys, xs = np.nonzero(mask)
    cx, foot, top = (xs.min() + xs.max()) / 2.0, ys.max() + 0.5, ys.min() - 0.5
    hh = foot - top
    norm = lambda rs: [[[round((x - cx) / hh, 6), round((foot - y) / hh, 6)] for x, y in ring] for ring in rs]
    data = {
        'source': 'public/media/logo.png',
        'width': round((xs.max() - xs.min() + 1) / hh, 6),
        'plate': norm(plate_r),
        'facets': norm(facet_r),
        'outline': norm(outline_r),
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump(data, f, separators=(',', ':'))
    print(f'[sign-outline] wrote {OUT}: width/height {data["width"]:.4f}, plate rings {len(plate_r)} '
          f'({sum(len(r) for r in plate_r)} pts), facets {len(facet_r)} ({sum(len(r) for r in facet_r)} pts), '
          f'outline {len(outline_r)} ({sum(len(r) for r in outline_r)} pts)')

    if '--debug' in sys.argv:
        dbg = np.zeros((H, W, 3), np.uint8)
        dbg[grown] = (250, 250, 250)
        dbg[mask] = (40, 40, 40)
        dbg[facets] = (120, 160, 220)
        for ring in plate_r:
            cv2.polylines(dbg, [ring.astype(np.int32).reshape(-1, 1, 2)], True, (220, 40, 40), 3)
        for ring in facet_r:
            cv2.polylines(dbg, [ring.astype(np.int32).reshape(-1, 1, 2)], True, (30, 120, 30), 3)
        Image.fromarray(dbg).resize((W // 4, H // 4), Image.LANCZOS).save(sys.argv[sys.argv.index('--debug') + 1])


if __name__ == '__main__':
    main()
