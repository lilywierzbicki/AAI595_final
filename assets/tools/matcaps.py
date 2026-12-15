"""Split the material board into eight sphere swatches usable as Three.js matcaps.

Each sphere is found by keying the flat board background, cropped to its
bounding circle, and everything outside the circle is filled with the sphere's
own rim colour (a matcap is only sampled inside the unit circle).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).parent))
import process as P  # noqa: E402

NAMES = ["tissue-soft", "tissue-translucent", "blood-oxygenated", "blood-deoxygenated",
         "artery-wall", "vein-wall", "vascular-glow", "plaque"]

src = sys.argv[1]
rgb = np.asarray(Image.open(src).convert("RGB")).astype(np.float32)
bg = P.estimate_bg(rgb)
dist = np.sqrt(((rgb - bg) ** 2).sum(2))
mask = ndimage.binary_fill_holes(ndimage.binary_opening(dist > 6, iterations=3))
lab, n = ndimage.label(mask)
objs = ndimage.find_objects(lab)
sizes = ndimage.sum(mask, lab, range(1, n + 1))
cands = sorted([(sizes[i], objs[i]) for i in range(n)], key=lambda t: -t[0])[:8]
boxes = [o for _, o in cands]
# order: rows top->bottom, then left->right
boxes.sort(key=lambda s: (round(s[0].start / (rgb.shape[0] / 2)), s[1].start))
out = []
for name, (ys, xs) in zip(NAMES, boxes):
    cy, cx = (ys.start + ys.stop) / 2, (xs.start + xs.stop) / 2
    r = min(ys.stop - ys.start, xs.stop - xs.start) / 2 * 0.985
    crop = rgb[int(cy - r):int(cy + r), int(cx - r):int(cx + r)]
    h, w, _ = crop.shape
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt((yy - h / 2) ** 2 + (xx - w / 2) ** 2) / (min(h, w) / 2)
    rim = crop[(d > 0.93) & (d < 0.97)].mean(0)
    crop = np.where((d > 0.97)[..., None], rim, crop)
    img = Image.fromarray(np.clip(crop, 0, 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS)
    meta = P.write_webp(img, P.PUBLIC / "materials" / f"matcap-{name}.webp", 86)
    out.append({"name": name, **meta})
print(json.dumps(out))
