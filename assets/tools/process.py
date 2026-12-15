"""Asset processing for the heart risk site.

Usage:
  python3 assets/tools/process.py key   <in.png> <out_stem> [--max 2048] [--crop x0,y0,x1,y1]
  python3 assets/tools/process.py plain <in.png> <out_stem> [--max 2048] [--crop x0,y0,x1,y1]

`key`   removes a flat studio background (estimated from the image border) and
        writes a transparent WebP pair: <out_stem>.webp (<= --max) and
        <out_stem>@mobile.webp (<= 1024).
`plain` writes an opaque WebP pair without keying.

Output stems are relative to assets/public/.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"


def estimate_bg(rgb: np.ndarray) -> np.ndarray:
    h, w, _ = rgb.shape
    b = max(4, min(h, w) // 100)
    border = np.concatenate([
        rgb[:b].reshape(-1, 3), rgb[-b:].reshape(-1, 3),
        rgb[:, :b].reshape(-1, 3), rgb[:, -b:].reshape(-1, 3),
    ])
    return np.median(border, axis=0)


def key_background(img: Image.Image, lo: float = 10.0, hi: float = 38.0, open_it: int = 2, close: float = 1.0, band: int = 4) -> Image.Image:
    rgb = np.asarray(img.convert("RGB")).astype(np.float32)
    bg = estimate_bg(rgb)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    # 1) solid core = clearly-not-background pixels, closed and hole-filled so
    #    pale highlights/rim light inside the silhouette are never punched out.
    h, w = dist.shape
    r = max(3, int(min(h, w) // 120 * close))
    yy, xx = np.ogrid[-r:r + 1, -r:r + 1]
    disk = (xx * xx + yy * yy) <= r * r
    core = dist > hi
    fine = ndimage.binary_opening(core, iterations=2)          # drop speckle
    if open_it > 2:
        # strong opening removes thin particle trails; then keep only fine
        # detail that lies close to that body so translucent edges survive
        body = ndimage.binary_opening(core, iterations=open_it)
        fine &= ndimage.binary_dilation(body, iterations=open_it + 6)
    core = fine
    core = ndimage.binary_closing(core, structure=disk, iterations=2)
    core = ndimage.binary_fill_holes(core)
    labels, n = ndimage.label(core)
    if n > 1:  # keep significant components only
        sizes = ndimage.sum(core, labels, range(1, n + 1))
        keep = [i + 1 for i, s in enumerate(sizes) if s > 0.002 * h * w]
        core = np.isin(labels, keep)
    # 2) soft edge band: alpha from colour distance only near the silhouette.
    inner = ndimage.binary_erosion(core, iterations=3)
    outer = ndimage.binary_dilation(core, iterations=band)
    t = np.clip((dist - lo) / (hi - lo), 0.0, 1.0)
    soft = t * t * (3 - 2 * t)
    alpha = np.where(inner, 1.0, np.where(outer, np.maximum(soft, core * 0.85), 0.0))
    # 3) re-open genuine background pockets enclosed by vessels (e.g. under the
    #    aortic arch): large connected areas that are essentially bg colour.
    pocket = core & (dist < 14)
    plab, pn = ndimage.label(pocket)
    if pn:
        idx = range(1, pn + 1)
        psz = ndimage.sum(pocket, plab, idx)
        pmean = ndimage.mean(dist, plab, idx)
        # genuine studio background is almost perfectly flat (mean dist < 4);
        # pale tissue (valve leaflets, glass shell) is textured and brighter.
        big = np.isin(plab, [i + 1 for i, (s, m) in enumerate(zip(psz, pmean))
                              if s > 0.0002 * h * w and m < 4.0])
        big = ndimage.binary_dilation(big, iterations=5)
        alpha = np.where(big, soft, alpha)
    alpha = ndimage.gaussian_filter(alpha, 0.7)
    alpha = np.clip(alpha, 0, 1)
    # decontaminate edge colour from the background
    a = alpha[..., None]
    with np.errstate(divide="ignore", invalid="ignore"):
        fg = np.where(a > 0.02, (rgb - (1 - a) * bg) / np.maximum(a, 1e-3), rgb)
    fg = np.clip(fg, 0, 255)
    out = np.dstack([fg, alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def trim(img: Image.Image, margin_frac: float = 0.04) -> Image.Image:
    if img.mode != "RGBA":
        return img
    a = np.asarray(img)[..., 3]
    ys, xs = np.where(a > 8)
    if len(xs) == 0:
        return img
    h, w = a.shape
    m = int(max(w, h) * margin_frac)
    x0, x1 = max(0, xs.min() - m), min(w, xs.max() + m + 1)
    y0, y1 = max(0, ys.min() - m), min(h, ys.max() + m + 1)
    return img.crop((x0, y0, x1, y1))


def fit(img: Image.Image, max_side: int) -> Image.Image:
    w, h = img.size
    s = min(1.0, max_side / max(w, h))
    if s >= 1.0:
        return img.copy()
    return img.resize((round(w * s), round(h * s)), Image.LANCZOS)


def write_webp(img: Image.Image, path: Path, quality: int) -> dict:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.png")
    img.save(tmp)
    args = ["cwebp", "-quiet", "-q", str(quality), "-m", "6", "-mt", "-sharp_yuv"]
    if img.mode == "RGBA":
        args += ["-alpha_q", "90", "-exact"]
    subprocess.run(args + [str(tmp), "-o", str(path)], check=True)
    tmp.unlink()
    return {"width": img.size[0], "height": img.size[1], "bytes": path.stat().st_size}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("mode", choices=["key", "plain"])
    p.add_argument("src")
    p.add_argument("stem")
    p.add_argument("--max", type=int, default=2048)
    p.add_argument("--mobile", type=int, default=1024)
    p.add_argument("--crop", default=None)
    p.add_argument("--quality", type=int, default=80)
    p.add_argument("--lo", type=float, default=10.0)
    p.add_argument("--hi", type=float, default=38.0)
    p.add_argument("--open", type=int, default=2)
    p.add_argument("--close", type=float, default=1.0)
    p.add_argument("--band", type=int, default=4)
    a = p.parse_args()

    img = Image.open(a.src)
    if a.crop:
        img = img.crop(tuple(int(v) for v in a.crop.split(",")))
    if a.mode == "key":
        img = trim(key_background(img, a.lo, a.hi, a.open, a.close, a.band))
    else:
        img = img.convert("RGB")
    desk = write_webp(fit(img, a.max), PUBLIC / f"{a.stem}.webp", a.quality)
    mob = write_webp(fit(img, a.mobile), PUBLIC / f"{a.stem}@mobile.webp", a.quality - 4)
    print(json.dumps({"stem": a.stem, "desktop": desk, "mobile": mob}))


if __name__ == "__main__":
    sys.exit(main())
