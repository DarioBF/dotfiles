"""Step 1: split the still into a logo-free plate and a 6-fold symmetric logo alpha.

Usage: python3 prep.py <wallhaven-framework.jpg> <workdir>
Writes plate.png, alpha_sym.npy and center.npy into <workdir> for render.py.
"""
import sys, os
import numpy as np
from PIL import Image

src, work = sys.argv[1], sys.argv[2]
os.makedirs(work, exist_ok=True)
im = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
cx, cy, R = 1920, 1080, 200          # the gear sits dead centre of the 3840x2160 image
crop = im[cy-R:cy+R, cx-R:cx+R].copy()
L = crop.mean(2)
yy, xx = np.mgrid[-R:R, -R:R] + 0.5
hole = np.hypot(xx, yy) < 152        # gear radius is ~144px

# Harmonic (Laplace) fill of the disk behind the gear: smooth, no ghost of the logo.
f = crop.copy(); f[hole] = crop[~hole & (np.hypot(xx, yy) < 170)].mean(0)
for _ in range(6000):
    avg = 0.25 * (np.roll(f, 1, 0) + np.roll(f, -1, 0) + np.roll(f, 1, 1) + np.roll(f, -1, 1))
    f[hole] = avg[hole]
grain = np.random.default_rng(1).normal(0, 0.5, crop.shape[:2])[..., None]
plate = im.copy(); plate[cy-R:cy+R, cx-R:cx+R][hole] = (f + grain)[hole]
Image.fromarray(np.clip(plate, 0, 255).astype(np.uint8)).save(os.path.join(work, 'plate.png'))

# Logo alpha from how much darker each pixel is than the filled sky.
LOGO = np.array([46., 52., 64.])
bgL = f.mean(2)
a = np.clip((bgL - L) / (bgL - LOGO.mean()), 0, 1); a[~hole] = 0; a[a < 0.03] = 0
a = a.astype(np.float32)

# The gear is only roughly 6-fold symmetric; averaging its six 60-degree rotations
# makes the loop close without a jump, then a smoothstep restores crisp edges.
w = np.mgrid[0:2*R, 0:2*R] + 0.5
cen = ((a * w[1]).sum() / a.sum(), (a * w[0]).sum() / a.sum())
A = Image.fromarray(a, 'F')
s = np.mean([np.asarray(A.rotate(60 * k, resample=Image.BICUBIC, center=cen)) for k in range(6)], 0)
t = np.clip((s - 0.35) / 0.3, 0, 1); t = (t * t * (3 - 2 * t)).astype(np.float32)
np.save(os.path.join(work, 'alpha_sym.npy'), t)
np.save(os.path.join(work, 'center.npy'), np.array(cen))
print('ok', work)
