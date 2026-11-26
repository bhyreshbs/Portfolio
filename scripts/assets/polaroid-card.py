"""Draw the polaroid card's images the way the site's canvas code did (textures.ts polaroidBackTexture /
captionTexture, objects.tsx photo crop), so they can be baked into the card instead of drawn in the browser.

  python scripts/assets/polaroid-card.py

Writes assets-src/blender/polaroid/{photo,back}.png. The photo is graded to sit in the dark scene's light.
Font: Caveat (handwriting), OFL, from node_modules/@fontsource.
Run `python -m pip install pillow` first if PIL is missing."""
import math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "assets-src", "blender", "polaroid")
FONTS = os.path.join(ROOT, "node_modules", "@fontsource")
os.makedirs(OUT, exist_ok=True)

# ---- front photo: square crop centred on the face (objects.tsx: 379 px square, y 0.33..0.70 from the top)
src = Image.open(os.path.join(ROOT, "public", "media", "profile.webp")).convert("RGB")
W, H = src.size  # 683 x 1024
x0 = round(0.2125 * W); y0 = round(0.33 * H); S = 379
photo = src.crop((x0, y0, x0 + S, y0 + S)).resize((1024, 1024), Image.LANCZOS)

def grade(im, exposure=0.80, warm=(1.045, 1.0, 0.905), sat=0.88, lift=0.035, shoulder=0.92, vignette=0.22, grain=0.010):
    """Make the photo read as a print lit by the scene's warm-white bar light, not a bright screen image:
    lower exposure, warm cast, a little desaturation, lifted blacks, rolled-off highlights, soft vignette, fine grain."""
    a = np.asarray(im).astype(np.float32) / 255.0
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4) * exposure
    lin *= np.array(warm, dtype=np.float32)
    lum = (lin * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(axis=2, keepdims=True)
    lin = lum + (lin - lum) * sat
    out = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.clip(lin, 0, None) ** (1 / 2.4) - 0.055)
    out = np.clip(out, 0, 1)
    out = out + (out - 0.5) * 0.10 * (1 - np.abs(out - 0.5) * 2)          # gentle S-curve
    out = lift + out * (shoulder - lift)                                    # film black lift + highlight shoulder
    h, w = out.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h * 0.45) / (h / 2)) ** 2) / 1.35
    out *= (1 - vignette * np.clip(r, 0, 1) ** 2.2)[..., None]
    out += np.random.default_rng(7).normal(0, grain, out.shape[:2])[..., None]
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))

photo = grade(photo)
photo.save(os.path.join(OUT, "photo.png"))

# ---- back (textures.ts polaroidBackTexture): 704 x 856, paper + printed mark + blue ink notes
SS = 2  # supersample for smooth strokes
w, h = 704 * SS, 856 * SS
rnd = random.Random(11)
back = Image.new("RGB", (w, h), "#d9d3c7")
d = ImageDraw.Draw(back, "RGBA")
for _ in range(5000):  # paper grain
    a = int(255 * (0.02 + rnd.random() * 0.04))
    x, y = rnd.random() * w, rnd.random() * h
    d.rectangle((x, y, x + 1.5 * SS, y + 1.5 * SS), fill=(90, 70, 50, a))
ink = (0x24, 0x41, 0x8F, 255)
hand = os.path.join(FONTS, "caveat", "files", "caveat-latin-400-normal.woff")
layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
g = ImageDraw.Draw(layer)
def text(s, size, x, y):
    g.text(((62 + x) * SS, y * SS), s, font=ImageFont.truetype(hand, size * SS), fill=ink, anchor="ls")
    return g.textlength(s, font=ImageFont.truetype(hand, size * SS)) / SS

text("Bhyresh BS", 92, 0, 178)
pts = [((62 + x) * SS, (202 + math.sin(x * 0.06) * 4) * SS) for x in range(0, 381, 6)]  # wavy underline
g.line(pts, fill=ink, width=4 * SS, joint="curve")
text("B.Tech,", 64, 0, 312)
bt = g.textlength("B.Tech, ", font=ImageFont.truetype(hand, 64 * SS)) / SS + 14
text("AI & ML", 64, bt, 312)
aw = g.textlength("AI & ML", font=ImageFont.truetype(hand, 64 * SS)) / SS
cx, cy, rx, ry = 62 + bt + aw / 2, 292, aw / 2 + 22, 44  # loose circle round "AI & ML"
arc = [((cx + rx * math.cos(t)) * SS, (cy + ry * math.sin(t)) * SS) for t in [0.3 + i * (2.15 * math.pi - 0.3) / 80 for i in range(81)]]
g.line(arc, fill=ink, width=3 * SS, joint="curve")
text("builds things where", 58, 0, 412)
text("ML, engineering &", 58, 0, 480)
text("design meet", 58, 0, 548)
g.line([((62 + 330) * SS, 590 * SS), ((62 + 365) * SS, 601 * SS), ((62 + 400) * SS, 560 * SS)], fill=ink, width=3 * SS, joint="curve")  # arrow
g.line([((62 + 388) * SS, 566 * SS), ((62 + 400) * SS, 556 * SS), ((62 + 404) * SS, 572 * SS)], fill=ink, width=3 * SS, joint="curve")
text("10 repos · 4 live demos", 52, 0, 668)

# the site rotates the ink by -0.035 rad (counter-clockwise on screen) about (62, 0)
layer = layer.rotate(math.degrees(0.035), center=(62 * SS, 0), resample=Image.BICUBIC)
back.paste(layer, (0, 0), layer)
back = back.resize((704, 856), Image.LANCZOS)
back.save(os.path.join(OUT, "back.png"))
print("wrote", OUT)
