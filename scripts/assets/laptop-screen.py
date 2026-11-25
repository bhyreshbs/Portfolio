"""Laptop screen for the bake (16:10): dark mountain desktop, menu bar, a terminal window with green prompt lines,
like Reference.jpg. The site draws its own live terminal; this image only lights the Blender scene the same way.
Writes assets-src/textures/laptop_screen.png (2560x1600)."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
W, H = 2560, 1600
wall = Image.open(os.path.join(ROOT, "assets-src", "textures", "wallpaper_sunset.png")).convert("RGB")
# desktop: the sunset wallpaper, cropped to 16:10 and dimmed to night
sw = round(wall.width * H / wall.height)
desk = wall.resize((sw, H)).crop(((sw - W) // 2, 0, (sw - W) // 2 + W, H))  # cover 16:10, centred
a = np.asarray(desk).astype(float) * np.array([0.32, 0.36, 0.48])
img = Image.fromarray(a.clip(0, 255).astype(np.uint8))
d = ImageDraw.Draw(img)
try:
    mono = ImageFont.truetype("consola.ttf", 34); ui = ImageFont.truetype("segoeui.ttf", 30)
except OSError:
    mono = ui = ImageFont.load_default()
d.rectangle((0, 0, W, 52), fill=(14, 15, 18))                       # menu bar
d.text((40, 8), "Terminal   Shell   Edit   View   Window", font=ui, fill=(220, 220, 225))
d.text((W - 330, 8), "Tue 21:42", font=ui, fill=(220, 220, 225))
X0, Y0, X1, Y1 = 150, 160, 2150, 1380                               # terminal window
d.rounded_rectangle((X0 + 10, Y0 + 14, X1 + 10, Y1 + 18), 26, fill=(5, 5, 7))      # shadow
d.rounded_rectangle((X0, Y0, X1, Y1), 24, fill=(24, 25, 28))
d.rounded_rectangle((X0, Y0, X1, Y0 + 66), 24, fill=(40, 41, 45)); d.rectangle((X0, Y0 + 40, X1, Y0 + 66), fill=(40, 41, 45))
for i, c in enumerate([(237, 106, 94), (245, 191, 79), (98, 197, 84)]):
    d.ellipse((X0 + 30 + i * 46, Y0 + 20, X0 + 58 + i * 46, Y0 + 48), fill=c)
d.text(((X0 + X1) // 2 - 150, Y0 + 14), "bhyresh — zsh — 120×32", font=ui, fill=(170, 170, 176))
G, Wt, Dm = (120, 220, 120), (215, 218, 222), (130, 134, 140)
lines = [(G, "bhyresh@workbench ~/portfolio % npm run build"), (Dm, "> tsc -b && vite build"), (Wt, "vite v8.3.8 building for production..."),
         (Wt, "√ 412 modules transformed."), (Dm, "dist/index.html                 4.12 kB"), (Dm, "dist/assets/index.js          113.40 kB │ gzip: 38.21 kB"),
         (G, "√ built in 2.84s"), (G, "bhyresh@workbench ~/portfolio % python train.py --epochs 40"), (Wt, "epoch 40/40  loss 0.0412  val_acc 0.968"),
         (G, "bhyresh@workbench ~/portfolio % ▌")]
for i, (c, t) in enumerate(lines):
    d.text((X0 + 40, Y0 + 100 + i * 50), t, font=mono, fill=c)
img = img.filter(ImageFilter.GaussianBlur(0.4))
out = os.path.join(ROOT, "assets-src", "textures", "laptop_screen.png"); img.save(out, optimize=True)
print("saved", os.path.normpath(out), img.size)
