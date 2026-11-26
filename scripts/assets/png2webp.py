"""png2webp.py in.png out.webp [quality]  (used by pack-models.mjs; needs Pillow)"""
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
q = int(sys.argv[3]) if len(sys.argv) > 3 else 90
im = Image.open(src).convert("RGB")
im.save(dst, "WEBP", quality=q, method=6)
print(dst, im.size)
