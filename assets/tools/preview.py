"""Composite a transparent WebP over dark and light surfaces for inspection."""
import sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
w, h = im.size
sheet = Image.new("RGB", (w * 2, h))
for i, c in enumerate([(16, 29, 36), (241, 245, 243)]):
    bg = Image.new("RGBA", (w, h), c + (255,)); bg.alpha_composite(im)
    sheet.paste(bg.convert("RGB"), (i * w, 0))
s = 1400 / sheet.size[0]
sheet.resize((int(sheet.size[0] * s), int(sheet.size[1] * s))).save(out)
