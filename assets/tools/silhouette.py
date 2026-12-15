"""Trace the keyed three-quarter heart into a single-path SVG outline.

Gives the frontend an *original anatomical* silhouette (derived from our own
reference, not a valentine shape) for the loader line-drawing and the nav icon.
Outputs assets/public/ui/heart-outline.svg (outer contour + great-vessel
openings as separate subpaths) and heart-outline.json with the raw points.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from skimage import measure

PUB = Path(__file__).resolve().parents[1] / "public"
RAW = Path(__file__).resolve().parents[1] / "raw/heart-34-v1.png"
rgb = np.asarray(Image.open(RAW).convert("RGB")).astype(np.float32)
border = np.concatenate([rgb[:8].reshape(-1, 3), rgb[-8:].reshape(-1, 3)])
dist = np.sqrt(((rgb - np.median(border, 0)) ** 2).sum(2))
m = ndimage.binary_fill_holes(ndimage.binary_closing(ndimage.binary_opening(dist > 16, iterations=3), iterations=7))
lab, n = ndimage.label(m)
m = lab == (np.argmax(ndimage.sum(m, lab, range(1, n + 1))) + 1)
ys, xs = np.where(m)
m = m[ys.min() - 20:ys.max() + 20, xs.min() - 20:xs.max() + 20]
a = ndimage.gaussian_filter(m.astype(np.float32), 5.0)
h, w = a.shape
contours = measure.find_contours(a, 0.5)
contours = sorted(contours, key=len, reverse=True)
outer = measure.approximate_polygon(contours[0], tolerance=1.6)
VB = 1000.0
s = VB / max(h, w)
ox, oy = (VB - w * s) / 2, (VB - h * s) / 2

def path(pts):
    pts = [(x * s + ox, y * s + oy) for y, x in pts]
    d = f"M{pts[0][0]:.1f} {pts[0][1]:.1f}" + "".join(f"L{x:.1f} {y:.1f}" for x, y in pts[1:]) + "Z"
    return d, pts

d, pts = path(outer)
# internal guide lines: the anterior interventricular groove & AV groove are
# drawn by the frontend; we only ship the outer silhouette here.
svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {VB:.0f} {VB:.0f}" fill="none">'
       f'<path d="{d}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>\n')
(PUB / "ui").mkdir(exist_ok=True)
(PUB / "ui/heart-outline.svg").write_text(svg)
(PUB / "ui/heart-outline.json").write_text(json.dumps({"viewBox": [0, 0, VB, VB], "points": [[round(x, 1), round(y, 1)] for x, y in pts]}))
print(len(pts), "points", (PUB / "ui/heart-outline.svg").stat().st_size, "bytes")
