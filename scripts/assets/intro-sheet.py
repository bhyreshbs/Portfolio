"""Contact sheet of intro-preview.py captures (local Python + Pillow, not Blender).

  python scripts/assets/intro-sheet.py <outdir> <view ...>    # writes <outdir>/sheet.jpg, three captures a row, half size
"""
import os
import sys

from PIL import Image, ImageDraw


def main():
    if len(sys.argv) < 3:
        raise SystemExit('usage: python intro-sheet.py <outdir> <view ...>')
    d, names = sys.argv[1], sys.argv[2:]
    ims = [Image.open(os.path.join(d, n + '.jpg')) for n in names]
    w, h = ims[0].size
    cols = min(3, len(ims))
    rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (w * cols // 2, h * rows // 2), (20, 20, 20))
    for k, (n, im) in enumerate(zip(names, ims)):
        t = im.resize((w // 2, h // 2))
        ImageDraw.Draw(t).text((6, 4), n, fill=(230, 230, 230))
        sheet.paste(t, ((k % cols) * w // 2, (k // cols) * h // 2))
    sheet.save(os.path.join(d, 'sheet.jpg'), quality=88)
    print('wrote', os.path.join(d, 'sheet.jpg'))


if __name__ == '__main__':
    main()
