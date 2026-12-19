# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pillow>=12"]
# ///
"""Cut the giraffe painting into layers (src/three/giraffe, src/components/sections/giraffe.tsx).

    npm run assets:giraffe        (uv run scripts/giraffe.py)

Reads  brand/art/giraffe-painting.jpeg   the painting, flat
       brand/art/giraffe-no-carrot.png   the same painting without the carrot
Writes public/assets/giraffe/*.{avif,webp}  and  src/data/giraffe-layers.ts

No AI: the ground is a flat maroon, so the giraffe is keyed by colour, and the carrot
is the difference between the two paintings. Soft edges are un-mixed (the ground's
colour is taken back out of every half-covered pixel), so a layer is clean on any
background. Stacked at rest the layers give the painting back (the script prints how
closely). All coordinates are pixels of the 1066 x 1600 painting.

`--check DIR` also writes QA sheets: every layer on maroon and on white, and the
painting against the recomposed layers.

TODO(ichi): the frame is drawn here (carved_frame), from the words "carved brown frame":
replace it with a straight-on photo of the cafe's own frame.
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "brand" / "art"
OUT = ROOT / "public" / "assets" / "giraffe"
DATA = ROOT / "src" / "data" / "giraffe-layers.ts"
W, H = 1066, 1600

load = lambda name: np.asarray(Image.open(ART / name).convert("RGB"), np.float32)
painting, bare = load("giraffe-painting.jpeg"), load("giraffe-no-carrot.png")
assert painting.shape == bare.shape == (H, W, 3)
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
blur = lambda a, s: nd.gaussian_filter(a, (s, s, 0) if a.ndim == 3 else s)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def big_parts(mask, smallest):
    labels, n = nd.label(mask)
    if not n:
        return mask
    sizes = nd.sum_labels(mask, labels, np.arange(n + 1))
    return (sizes >= smallest)[labels] & mask


def nearest(color, known):
    """every pixel takes the colour of the closest known one"""
    iy, ix = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    return color[iy, ix]


def fill_smooth(color, known):
    """fill what is unknown with a smooth surface through what is known (coarse to fine blurs)"""
    out, have = np.where(known[..., None], color, 0), known.astype(np.float32)
    result, done = out.copy(), known.copy()
    for s in (4, 10, 24, 60, 140):
        w = blur(have, s)
        est = blur(out, s) / np.maximum(w, 1e-6)[..., None]
        new = ~done & (w > (0.04 if s < 140 else 1e-4))
        result[new], done = est[new], done | new
    result = np.where(done[..., None], result, nearest(result, done))
    soft = blur(result, 14)  # no visible steps between the scales
    k = np.clip(nd.distance_transform_edt(~known) / 10, 0, 1)[..., None]
    return np.where(known[..., None], color, result * (1 - k) + soft * k)


# ---- 1. the giraffe against the ground (from the painting without the carrot) -------------
# maroon and its shadow are much redder than they are blue; white is not, navy is the other way round
def fit(value, where):
    """a smooth surface (cubic in x and y) through the pixels of `where`"""
    u, v = xx / W - 0.5, yy / H - 0.5
    terms = np.stack([u**i * v**j for i in range(4) for j in range(4 - i)], -1)
    pick = np.flatnonzero(where)[::37]
    k, *_ = np.linalg.lstsq(terms.reshape(-1, terms.shape[-1])[pick], value.ravel()[pick], rcond=None)
    return (terms @ k).astype(np.float32)


red = blur(bare[..., 0], 1.4)
warm = nd.gaussian_filter(bare[..., 0] - bare[..., 2], 0.6)
plain = nd.binary_erosion(warm > 50, iterations=5)
for _ in range(3):  # the lit ground, without the shadow
    lit_red = fit(red, plain)
    plain = plain & (red > 0.93 * lit_red)
in_shade = red < 0.89 * lit_red
key = warm < np.where(in_shade, 22, 35)
core = big_parts(key, 4000)
# the lashes are thin: their loose ends count when they are right beside the head
core |= big_parts(key, 10) & nd.binary_dilation(core, iterations=14) & (yy > 560) & (yy < 680)
core = nd.binary_fill_holes(core)
ground = ~nd.binary_dilation(core, iterations=4)
ground_color = fill_smooth(bare, ground)  # the ground as seen (with its shadow), everywhere


def matte(image, inside, behind, reach=3):
    """alpha and clean colour: near the edge each pixel is a mix of the paint inside and the colour behind"""
    sure = nd.binary_erosion(inside, iterations=2) | (inside & (warm < -8))
    weight = blur(sure.astype(np.float32), 0.7)[..., None]
    paint = nearest(blur(np.where(sure[..., None], image, 0), 0.7) / np.maximum(weight, 1e-3), sure)
    d = paint - behind
    a = np.clip(((image - behind) * d).sum(2) / np.maximum((d * d).sum(2), 60), 0, 1)
    a = np.where(sure, 1, np.where(nd.binary_dilation(inside, iterations=reach), a, 0))
    a = np.where(a < 0.08, 0, np.where(a > 0.96, 1, a))
    return a.astype(np.float32), np.where((a > 0.98)[..., None], image, paint)


giraffe_a, giraffe_c = matte(bare, core, ground_color)

# ---- 2. the painted shadow and the empty canvas ----------------------------------------------
shadow_core = big_parts(in_shade & ground & ~nd.binary_dilation(core, iterations=8) & (xx > 60) & (xx < 780) & (yy > 170), 500)
shadow_core = nd.binary_closing(nd.binary_opening(shadow_core, iterations=1), iterations=3)
clear = ground & ~nd.binary_dilation(shadow_core, iterations=16) & ~nd.binary_dilation(core, iterations=16)
canvas_c = blur(fill_smooth(bare, clear), 9)
# the weave and the brush come back from a clean piece of the same canvas, mirrored to cover it all
patch = (bare - blur(bare, 9))[1080:1560, 740:1040]
tile = np.concatenate([np.concatenate([patch, patch[:, ::-1]], 1)] * 2, 1)
tile = np.concatenate([np.concatenate([tile, tile[::-1]], 0)] * 2, 0)[:H, :W]
keep = blur((~clear).astype(np.float32), 4)[..., None]
canvas_c = np.clip((canvas_c + tile) * keep + bare * (1 - keep), 0, 255)

# behind the giraffe nobody painted a shadow: it runs on from the side it is seen on, as far as the
# giraffe's own outline reaches (the light comes from the top right)
row = core.any(1)
neck_right = np.where(row, W - core[:, ::-1].argmax(1), 0)[:, None]
outline = nd.shift(core.astype(np.float32), (50, -88), order=0) > 0.5
behind = ~ground & np.where(yy > 985, xx < neck_right - 42, outline)
shade = nd.binary_closing(shadow_core | behind, iterations=9)
shade = np.where(ground & ~nd.binary_dilation(core, iterations=11), shadow_core, shade)
shadow_a = blur(nd.binary_fill_holes(shade).astype(np.float32), 2.0)
shadow_c = blur(fill_smooth(bare, nd.binary_erosion(shadow_core, iterations=3)), 3)

# ---- 3. the carrot: where the two paintings differ ---------------------------------------------
line = lambda pts, at: np.interp(at, [p[0] for p in pts], [p[1] for p in pts])
# the muzzle that holds it (lower edge, x -> y), in the painting
MUZZLE = [(430, 916), (440, 919), (470, 918), (474, 928), (479, 938), (490, 957), (500, 968), (515, 980), (530, 986), (546, 988), (560, 987), (575, 981),
          (590, 970), (602, 955), (608, 941), (610, 914), (640, 910), (670, 908)]
above_muzzle = smoothstep(-0.9, 0.9, line(MUZZLE, xx) - yy) * ((xx > 414) & (xx < 672))
orange = painting[..., 0] - painting[..., 2] > 78
diff = np.sqrt(((painting - bare) ** 2).sum(2))
tone = painting.mean(2) / np.maximum(bare.mean(2), 1)
box = (yy > 835) & (yy < 1275) & (xx < 1000)
# its cast shadow on the canvas: the same colour, darker, under the body
body_low = line([(350, 1030), (372, 1034), (420, 1032), (465, 1019), (540, 1005), (640, 988), (740, 975), (800, 960), (840, 964), (900, 985), (1000, 993)], xx)
flat = np.abs(painting[..., 0] / np.maximum(bare[..., 0], 1) - painting[..., 1] / np.maximum(bare[..., 1], 1)) < 0.34
cast = (yy > body_low - 3) & (xx > 372) & (giraffe_a < 0.5) & (tone < 0.97) & flat & (painting[..., 0] < 92) & (yy < 1130)
carrot_a = smoothstep(12, 46, nd.gaussian_filter(diff, 0.5)) * box * (1 - cast) * (above_muzzle < 0.5)
warm_paint = nd.binary_dilation(big_parts(nd.gaussian_filter(painting[..., 0] - painting[..., 2], 0.8) > 48, 400), iterations=1)
held = (xx > 424) & (xx < 648)  # over the neck and the cheeks only the carrot's own colours count
carrot_a = np.where(held, blur(warm_paint.astype(np.float32), 0.8) * box * (carrot_a > 0.02), carrot_a)
carrot_a = np.where(big_parts(carrot_a > 0.12, 24), carrot_a, 0)
solid = nd.binary_fill_holes(big_parts((carrot_a > 0.6) & (xx > 352), 1500)) & (xx > 352)
carrot_a = np.maximum(carrot_a, nd.binary_erosion(solid, iterations=1))
a3 = np.maximum(carrot_a, 0.02)[..., None]
carrot_c = np.clip((painting - (1 - a3) * bare) / a3, 0, 255)
sure = carrot_a > 0.9
carrot_c = np.where((carrot_a < 0.35)[..., None], nearest(carrot_c, sure), carrot_c)
# the part the muzzle hides: the body runs on behind it (it shows when the carrot slides out)
# with the dark line around the muzzle
crease = smoothstep(26, 15, nd.distance_transform_edt(above_muzzle < 0.5)) * (yy > 905) * smoothstep(440, 452, xx) * smoothstep(644, 632, xx)
top = line([(462, 921), (620, 915)], xx)
bite = (above_muzzle > 0.02) & (xx > 462) & (xx < 622) & (yy > top)
k = np.clip((xx - 458) / 168, 0, 1)
low = line([(462, 1016), (540, 1003), (620, 991)], xx)
v = np.clip((yy - top) / (low - top), 0, 1)  # the same height on the body, left and right of the muzzle
pick_px = lambda x, t, b: painting[np.clip(t + v * (b - t), 0, H - 1).astype(int), np.clip(x, 0, W - 1).astype(int)]
fl = pick_px(456 - (xx - 462) * 0.42, 922, 1014)
fr = pick_px(628 + (622 - xx) * 0.42, 915, 989)
body = blur(fl * (1 - k)[..., None] + fr * k[..., None], 1.2)
carrot_seen = carrot_c
own = nd.binary_erosion(warm_paint, iterations=4) | (nd.binary_erosion(warm_paint, iterations=2) & (yy < body_low - 6))
carrot_c = np.where((held & ~own)[..., None], nearest(carrot_c, own & held), carrot_c)
bite |= (crease > 0.3) & (yy > top) & (yy < low - 1)
mend = np.maximum(bite, crease * (yy > top))[..., None]
carrot_c = carrot_c * (1 - mend) + body * mend
carrot_a = np.maximum(carrot_a, blur(bite.astype(np.float32), 0.6) * (bite | (carrot_a > 0)))

cast_a = np.clip(1 - blur(tone, 1.2), 0, 1) * blur(nd.binary_opening(cast & ~(carrot_a > 0.5), iterations=1).astype(np.float32), 1.5)
cast_c = np.zeros_like(bare) + np.array([20, 8, 5], np.float32)
cast_a = np.clip(cast_a * 1.12, 0, 1)

# ---- 4. the giraffe in parts --------------------------------------------------------------------
# the head's lower edge over the neck, in the painting without the carrot
JAW = [(400, 936), (462, 937), (470, 944), (479, 953), (483, 964), (492, 980), (508, 994), (530, 1003), (545, 1004.5), (565, 1002), (583, 995), (598, 983),
       (606, 968), (611, 958), (625, 948), (638, 940), (700, 939)]
EAR_L = [(225, 330), (300, 372), (440, 392), (466, 393), (490, 381), (512, 382), (545, 367), (566, 360), (590, 358)]  # y -> x
EAR_R = [(150, 700), (400, 681), (426, 676), (460, 677), (500, 684), (515, 685), (545, 692), (566, 720), (590, 724)]

over_neck = smoothstep(-0.9, 0.9, line(JAW, xx) - yy)
left_of = smoothstep(-0.9, 0.9, line(EAR_L, yy) - xx) * (yy > 215) * (yy < 582)
right_of = smoothstep(-0.9, 0.9, xx - line(EAR_R, yy)) * (yy > 262) * (yy < 582)

head_a = giraffe_a * over_neck * (1 - left_of) * (1 - right_of)
head_c = giraffe_c


def ear(side, reach=34):
    """the ear, running on under the head so no gap opens when the two part"""
    own = side > 0.5
    near = nd.distance_transform_edt(~own)
    under = (near < reach) & (nd.distance_transform_edt(giraffe_a > 0.97) > 7)
    color = np.where((side > 0.98)[..., None], giraffe_c, np.array([233, 229, 226], np.float32))
    return np.where(side > 0.98, giraffe_a, np.where(under, 1, giraffe_a * side)), color


ear_l_a, ear_l_c = ear(left_of)
ear_r_a, ear_r_c = ear(right_of)

# the neck runs on under the head too: its own pattern, mirrored
MIRROR, TOP = 1008, 862
src_y = np.where(yy < MIRROR, 2 * MIRROR - yy, yy).astype(int).clip(0, H - 1)
grow = np.arange(W)
neck_a0 = np.where(yy >= MIRROR, giraffe_a, np.where((over_neck < 0.02), giraffe_a, giraffe_a[src_y, grow]))
neck_a = neck_a0 * (yy >= TOP) * np.where((xx > 440) & (xx < 660) | (yy > 1005), 1, 0)
neck_c = np.where(((over_neck < 0.02) | (yy >= MIRROR))[..., None], giraffe_c, giraffe_c[src_y, grow])

# the mouth as the painting has it, holding the carrot: a patch over the head and the carrot
mouth_a = above_muzzle * smoothstep(884, 892, yy) * ((xx > 412) & (xx < 672)) * np.where((xx < 470) | (xx > 610), giraffe_a, 1)
clean = nd.binary_erosion((above_muzzle > 0.98) & (painting[..., 0] - painting[..., 2] < 30), iterations=1)
mouth_c = np.where(clean[..., None], painting, nearest(painting, clean))
# the dark line where the carrot is held: only while it is held
crease_a, crease_c = crease * (above_muzzle < 0.98) * carrot_a * (yy > top), carrot_seen

# ---- 5. depth: how far each point of the head and the neck bulges towards us (0-255) --------------
inside = nd.distance_transform_edt(head_a > 0.5)
round_ = np.sqrt(1 - (1 - np.clip(inside / 120, 0, 1)) ** 2)
bump = lambda x, y, sx, sy: np.exp(-(((xx - x) / sx) ** 2 + ((yy - y) / sy) ** 2))
head_d = 0.52 * round_ + 0.42 * bump(543, 890, 74, 92) + 0.2 * bump(543, 690, 60, 190) + 0.08 * (bump(405, 650, 42, 46) + bump(680, 650, 42, 46))
head_d *= 1 - 0.55 * smoothstep(440, 300, yy)  # the horns stand further back
weight = np.maximum(blur((head_a > 0.5).astype(np.float32), 13), 1e-3)
head_d = np.clip(blur(head_d * (head_a > 0.5), 13) / weight, 0, 1)
row = neck_a > 0.5
x0 = np.where(row.any(1), row.argmax(1), 460)
x1 = np.where(row.any(1), W - row[:, ::-1].argmax(1), 640)
x0, x1 = nd.gaussian_filter1d(x0.astype(float), 12), nd.gaussian_filter1d(x1.astype(float), 12)
across = (xx - ((x0 + x1) / 2)[:, None]) / ((x1 - x0) / 2)[:, None]
neck_d = np.sqrt(np.clip(1 - np.clip(across, -1, 1) ** 2, 0, 1))


# ---- 6. the frame ------------------------------------------------------------------------------------
BORDER, LIP, CAST = 112, 9, 64  # the moulding's width outside the painting, its overlap, room for its shadow on the wall


def carved_frame():
    """a carved brown moulding, lit from the top left like the painting's own shadow"""
    m = BORDER + CAST
    w, h = W + 2 * m, H + 2 * m
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    x, y = x - m + 0.5, y - m + 0.5
    cx, cy, hw, hh = W / 2, H / 2, W / 2 - LIP, H / 2 - LIP
    dx, dy = np.abs(x - cx) - hw, np.abs(y - cy) - hh
    side = dx > dy  # which rail: left/right, or top/bottom (they meet on the mitre)
    full = BORDER + LIP
    t = np.where(side, dx, dy) / full
    u = np.where(side, y - cy, x - cx)
    half = np.where(side, hh, hw) + full
    bell = lambda a, b: np.sqrt(np.clip(1 - ((t - (a + b) / 2) / ((b - a) / 2)) ** 2, 0, 1))

    def cells(period):
        n = np.round(half / period)
        p = half / n
        return ((u / p + 0.5) % 1 - 0.5) * 2, p  # -1..1 in each cell

    z = 0.30 * smoothstep(0, 0.05, t) * (1 - smoothstep(0.96, 1.0, t))
    b, p = cells(21.0)
    r = np.hypot(b * p / 2, (t - 0.135) * full)
    z += 0.42 * np.sqrt(np.clip(1 - (r / 9.0) ** 2, 0, 1))  # a row of pearls
    z += 0.30 * bell(0.24, 0.84) ** 1.2  # the broad swell the leaves are cut into
    v = np.clip((t - 0.25) / 0.57, 0, 1)

    def leaves(shift, width, lift):
        c, _ = cells(86.0)
        c = ((c / 2 + 0.5 + shift) % 1 - 0.5) * 2
        edge = width * np.sin(np.pi * np.clip(v * 0.94 + 0.05, 0, 1)) ** 0.9 * (1 + 0.10 * np.cos(v * 26))
        q = np.abs(c) / np.maximum(edge, 1e-3)
        leaf = np.clip(1 - q**2, 0, 1) ** 0.5
        vein = np.exp(-((c / 0.055) ** 2)) * 0.34 + 0.15 * (0.5 + 0.5 * np.cos((v * 1.35 + np.abs(c) * 0.75) * 34)) * np.clip(1.2 - q, 0, 1)
        return np.where((v > 0) & (v < 1), leaf * lift - vein * leaf, 0)

    z += 0.62 * np.maximum(leaves(0.0, 0.92, 1.0), leaves(0.5, 0.74, 0.62))
    z += 0.34 * bell(0.85, 0.985)  # the outer rail, with a slow rope on it
    c, _ = cells(30.0)
    z -= 0.07 * (0.5 + 0.5 * np.cos((c + (t - 0.91) * 14) * np.pi)) * (bell(0.86, 0.975) > 0)
    # a rosette over each mitre
    rx, ry = dx - full * 0.53, dy - full * 0.53
    rr, an = np.hypot(rx, ry) / 47, np.arctan2(ry, rx)
    petal = 0.80 + 0.2 * np.cos(an * 8)
    rose = np.clip(1 - (rr / petal) ** 3, 0, 1) ** 0.5 * (0.98 + 0.16 * np.cos(an * 8) * np.clip(rr * 2, 0, 1)) - 0.3 * np.exp(-(((rr - 0.36) / 0.07) ** 2))
    z = np.where(rr < petal, 0.42 + 0.72 * rose, z)

    z = nd.gaussian_filter(z, 0.9) * 15.0
    gy, gx = np.gradient(z)
    n = 1 / np.sqrt(gx**2 + gy**2 + 1)
    light = np.array([-0.48, -0.62, 0.62])
    diffuse = np.clip((-gx * light[0] - gy * light[1] + light[2]) * n, 0, None)
    shine = np.clip((-gx * -0.30 - gy * -0.42 + 0.86) * n, 0, 1) ** 26
    hollow = np.clip((z - nd.gaussian_filter(z, 7)) / 9, -0.55, 0.4)
    rng = np.random.default_rng(1)
    noise = rng.standard_normal((h, w)).astype(np.float32)
    grain = np.where(side, nd.gaussian_filter(noise, (26, 0.9)), nd.gaussian_filter(noise, (0.9, 26)))
    grain = grain / grain.std()
    wood = np.array([116, 66, 38], np.float32) * (1 + 0.055 * grain + 0.5 * hollow)[..., None]
    rgb = wood * (0.30 + 0.98 * diffuse)[..., None] + np.array([255, 196, 140], np.float32) * (0.15 * shine)[..., None]

    d = np.maximum(dx, dy)
    alpha = smoothstep(-0.7, 0.7, d) * smoothstep(0.7, -0.7, d - full)
    # its shadow: a thin dark line on the canvas under the lip, a soft one on the wall
    rect = lambda ox, oy: ((np.abs(x - cx - ox) < hw + full) & (np.abs(y - cy - oy) < hh + full)).astype(np.float32)
    wall = np.maximum(nd.gaussian_filter(rect(6, 14), 15) * 0.42, nd.gaussian_filter(rect(1, 3), 3) * 0.3) * (d > full - 2)
    fade = np.minimum.reduce([x + m, y + m, w - m - x, h - m - y]) / 26
    wall *= np.clip(fade, 0, 1)
    under = 0.5 * np.clip(1 + d / 16, 0, 1) ** 2 * (d < 1) * np.where((x < cx - hw + 20) | (y < cy - hh + 20), 1, 0.45)
    dark = np.maximum(wall, under)
    a = alpha + dark * (1 - alpha)
    color = (rgb * alpha[..., None] + np.array([30, 12, 8], np.float32) * (dark * (1 - alpha))[..., None]) / np.maximum(a, 1e-3)[..., None]
    return np.clip(a, 0, 1), np.clip(color, 0, 255), (-m, -m, W + m, H + m)


# ---- 7. write ----------------------------------------------------------------------------------------------
def rgba(a, c):
    return np.dstack([np.clip(c, 0, 255), np.clip(a, 0, 1) * 255]).round().astype(np.uint8)


def crop(a, c, pad=6):
    ys, xs = np.where(a > 0.004)
    x0, y0 = max(0, xs.min() - pad) // 2 * 2, max(0, ys.min() - pad) // 2 * 2
    x1, y1 = min(W, (xs.max() + 1 + pad + 1) // 2 * 2), min(H, (ys.max() + 1 + pad + 1) // 2 * 2)
    return rgba(a, c)[y0:y1, x0:x1], (int(x0), int(y0), int(x1), int(y1))


def resize(px, size):
    """resize with premultiplied alpha, so transparent pixels never bleed into an edge"""
    f = px.astype(np.float32)
    al = f[..., 3:] / 255
    chans = [Image.fromarray(ch).resize(size, Image.Resampling.LANCZOS) for ch in np.moveaxis(np.dstack([f[..., :3] * al, f[..., 3]]), 2, 0)]
    o = np.dstack([np.asarray(ch) for ch in chans])
    o[..., :3] /= np.maximum(o[..., 3:] / 255, 1 / 255)
    return np.clip(o, 0, 255).round().astype(np.uint8)


def crisp(px, z, gain=3.2):
    """enlarge painted shapes z times and keep their edges sharp: each transition is made steeper, inside
    the range its own neighbourhood already has (no halo, no new detail)"""
    h, w = px.shape[:2]
    big = resize(px, (w * z, h * z)).astype(np.float32)
    f = px.astype(np.float32)
    up = lambda a: np.dstack([np.asarray(Image.fromarray(c).resize((w * z, h * z), Image.Resampling.BICUBIC)) for c in np.moveaxis(a, 2, 0)])
    lo, hi = up(nd.minimum_filter(f, (3, 3, 1))), up(nd.maximum_filter(f, (3, 3, 1)))
    lo, hi = np.minimum(lo, hi), np.maximum(lo, hi)
    strength = smoothstep(26, 90, (hi - lo).max(2))[..., None]
    sharp = np.clip((big - (lo + hi) / 2) * gain + (lo + hi) / 2, lo, hi)
    return np.clip(big * (1 - strength) + sharp * strength, 0, 255).round().astype(np.uint8)


sizes: dict[str, int] = {}


jobs = []
pool = ThreadPoolExecutor(6)


def save(*args):
    jobs.append(pool.submit(write, *args))


def write(name, px, q_avif=58, q_webp=82):
    im = Image.fromarray(px)
    if px.shape[2] == 4 and px[..., 3].min() == 255:
        im = im.convert("RGB")
    im.save(OUT / f"{name}.avif", quality=q_avif, speed=4, max_threads=1)
    im.save(OUT / f"{name}.webp", quality=q_webp, alpha_quality=92, method=6)
    for ext in ("avif", "webp"):
        sizes[f"{name}.{ext}"] = (OUT / f"{name}.{ext}").stat().st_size


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.*"):
        if old.suffix in (".avif", ".webp"):
            old.unlink()
    full = lambda a, c: (rgba(a, c), (0, 0, W, H))
    frame_a, frame_c, frame_rect = carved_frame()
    layers = {
        "canvas": full(np.ones((H, W), np.float32), canvas_c),
        "shadow": crop(shadow_a, shadow_c),
        "carrot-shadow": crop(cast_a, cast_c),
        "neck": crop(neck_a, neck_c),
        "frame": (rgba(frame_a, frame_c), frame_rect),
        "ear-left": crop(ear_l_a, ear_l_c),
        "ear-right": crop(ear_r_a, ear_r_c),
        "head": crop(head_a, head_c),
        "carrot": crop(carrot_a, carrot_c),
        "crease": crop(crease_a, crease_c),
        "mouth": crop(mouth_a, mouth_c),
    }
    quality = {"canvas": (62, 80), "shadow": (45, 70), "frame": (50, 76)}
    rects = {}
    for name, (px, rect) in layers.items():
        rects[name] = rect
        if name == "neck":  # it fills the screen: twice and four times the painting's own pixels
            save("neck-1x", crisp(px, 2), 50, 76)
            save("neck-2x", crisp(px, 4), 42, 66)
            continue
        h, w = px.shape[:2]
        save(f"{name}-2x", px, *quality.get(name, (58, 82)))
        save(f"{name}-1x", resize(px, (w // 2, h // 2)), *quality.get(name, (58, 82)))
    for name, d in (("head", head_d), ("neck", neck_d)):
        x0, y0, x1, y1 = rects[name]
        im = Image.fromarray((d[y0:y1, x0:x1] * 255).round().astype(np.uint8)).resize(((x1 - x0) // 4, (y1 - y0) // 4), Image.Resampling.LANCZOS)
        im.save(OUT / f"{name}-depth.webp", quality=90, method=6)
        sizes[f"{name}-depth.webp"] = (OUT / f"{name}-depth.webp").stat().st_size

    # the first frame, in one file: the painting itself in its frame
    fx0, fy0, fx1, fy1 = frame_rect
    base = np.zeros((fy1 - fy0, fx1 - fx0, 4), np.float32)
    base[-fy0 : H - fy0, -fx0 : W - fx0] = np.dstack([painting, np.full((H, W), 255.0)])
    over = layers["frame"][0].astype(np.float32)
    oa, ba = over[..., 3:] / 255, base[..., 3:] / 255
    out_a = oa + ba * (1 - oa)
    framed = np.dstack([(over[..., :3] * oa + base[..., :3] * ba * (1 - oa)) / np.maximum(out_a, 1e-3), out_a * 255]).round().astype(np.uint8)
    poster_widths = [480, 800, 1200]
    for w in poster_widths:
        save(f"framed-{w}", resize(framed, (w, round(w * framed.shape[0] / framed.shape[1]))), 48, 72)

    for job in jobs:
        job.result()
    ts = "".join(f'  {json.dumps(n)}: {list(r)},\n' for n, r in rects.items())
    DATA.write_text(
        "// Generated by scripts/giraffe.py (npm run assets:giraffe): do not edit.\n"
        "// Where each layer of the giraffe painting sits, in pixels of the painting: [x0, y0, x1, y1].\n"
        "// Files: public/assets/giraffe/<name>-1x and -2x (.avif, .webp). -2x has one image pixel per unit, -1x half of one;\n"
        "// the neck, which fills the screen, has four and two.\n"
        "// Imported by vite.config.ts (the poster's preload): keep this file free of imports.\n\n"
        f"export const PAINTING = {{ width: {W}, height: {H} }} as const;\n\n"
        f"export const giraffeRects = {{\n{ts}}} as const;\n\n"
        "export type GiraffeLayer = keyof typeof giraffeRects;\n\n"
        f"/** the framed painting as one image (public/assets/giraffe/framed-<width>); its box is giraffeRects.frame */\n"
        f"export const framedWidths = {poster_widths} as const;\n"
    )

    # at rest the stack must be the painting
    stack = layers["canvas"][0][..., :3].astype(np.float32)
    for name in ("shadow", "carrot-shadow", "neck", "ear-left", "ear-right", "head", "carrot", "crease", "mouth"):
        px, (x0, y0, x1, y1) = layers[name]
        a = px[..., 3:].astype(np.float32) / 255
        stack[y0:y1, x0:x1] = stack[y0:y1, x0:x1] * (1 - a) + px[..., :3] * a
    err = np.abs(stack - painting).mean(2)[LIP : H - LIP, LIP : W - LIP]
    print(f"recomposed vs painting: mean {err.mean():.2f}/255, 99% of pixels under {np.percentile(err, 99):.0f}, over 40: {100 * (err > 40).mean():.2f}%")
    for name, n in sorted(sizes.items()):
        print(f"  {name:24s} {n / 1024:7.1f} KB")
    print(f"total {sum(sizes.values()) / 1e6:.2f} MB")

    if "--check" in sys.argv:
        d = Path(sys.argv[sys.argv.index("--check") + 1])
        d.mkdir(parents=True, exist_ok=True)
        for bg, tint in (("maroon", (142, 63, 48)), ("white", (255, 255, 255))):
            sheet = Image.new("RGB", (2200, 1700), tint)
            x = 10
            for name, size in (("head", 1.0), ("neck", 1.0), ("ear-left", 1.0), ("ear-right", 1.0), ("shadow", 0.55), ("mouth", 1.0)):
                im = Image.open(OUT / f"{name}-2x.webp").convert("RGBA")
                im = im.resize((round(im.width * size), round(im.height * size)))
                sheet.paste(im, (x, 10), im)
                x += im.width + 12
            for name, px_, py_ in (("carrot", 10, 960), ("carrot-shadow", 1050, 1000), ("mouth", 1050, 1200)):
                im = Image.open(OUT / f"{name}-2x.webp").convert("RGBA")
                sheet.paste(im, (px_, py_), im)
            sheet.save(d / f"layers-{bg}.png")
            zoom = Image.new("RGB", (1800, 1300), tint)
            for name, box, at in (("head", (320, 560, 420, 680), (0, 0)), ("head", (690, 560, 760, 680), (600, 0)), ("head", (380, 135, 500, 245), (1100, 0)),
                                  ("carrot", (5, 845, 305, 1060), (0, 700)), ("carrot", (430, 890, 660, 1040), (920, 700))):
                px, (x0, y0, *_) = layers[name]
                im = Image.fromarray(px).crop((box[0] - x0, box[1] - y0, box[2] - x0, box[3] - y0))
                z = 5 if name == "head" else 3
                im = im.resize((im.width * z, im.height * z), Image.Resampling.BICUBIC)
                zoom.paste(im, at, im)
            zoom.save(d / f"zoom-{bg}.png")
        pair = Image.new("RGB", (W * 3 + 40, H), "#222")
        pair.paste(Image.fromarray(painting.astype(np.uint8)), (0, 0))
        pair.paste(Image.fromarray(stack.round().clip(0, 255).astype(np.uint8)), (W + 20, 0))
        pair.paste(Image.fromarray(canvas_c.round().astype(np.uint8)), (2 * W + 40, 0))
        pair.save(d / "stack.png")
        Image.fromarray(framed).save(d / "framed.png")
        Image.fromarray((head_d * 255).astype(np.uint8)).save(d / "depth.png")
        Image.fromarray(np.clip(err * 5, 0, 255).astype(np.uint8)).save(d / "error.png")


main()
