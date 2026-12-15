"""Tone the generated ambient background down so foreground text stays readable.

Pulls every pixel back toward Porcelain #F1F5F3, pulling dark areas back harder,
and blurs away the grain (grain bloats WebP and fights the procedural ECG).
"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

src, dst = sys.argv[1], sys.argv[2]
rgb = np.asarray(Image.open(src).convert("RGB")).astype(np.float32)
rgb = np.stack([ndimage.gaussian_filter(rgb[..., c], 8) for c in range(3)], -1)
porcelain = np.array([241, 245, 243], np.float32)
lum = (rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)) / 255.0
k = np.clip(0.25 + 0.45 * (lum - 0.25) / 0.7, 0.25, 0.7)[..., None]
out = porcelain + (rgb - porcelain) * k
# light dither so smooth gradients don't band after WebP encoding
out += np.random.default_rng(7).normal(0, 0.9, out.shape)
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(dst)
