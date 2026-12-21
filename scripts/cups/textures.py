# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pillow>=12"]
# ///
"""Paint the drinks: what the liquid, the foam and the drops look like, as pictures for build.py and the page.

    uv run scripts/cups/textures.py [iced-matcha] [iced-rose] [hot-chocolate] [dew]      all of them: ~1 min

Writes brand/blender/textures/  iced-matcha, iced-rose, hot-chocolate: colour and normal maps (build.py puts them on)
       public/models/textures/  cup-dew: the drops on the cold cups (src/three/drinks/dew.ts)

Everything is computed here, in linear light, and written as sRGB by this file: no renderer and no colour
management in between, so a colour is what it says. The matcha sinking into the milk is a small fluid simulation;
the froth is thousands of drawn bubbles. No photo is used. Sizes and places come from geometry.py, in cm.
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import fft, ndimage

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "cups"))
sys.dont_write_bytecode = True
import geometry as g  # noqa: E402

OUT = ROOT / "brand" / "blender" / "textures"
SHIPPED = ROOT / "public" / "models" / "textures"
W = 1536  # px across the iced picture; 1.5 times as high
SIDE_H = W // 2
rng = np.random.default_rng(7)


# --- colour --------------------------------------------------------------------------------------
def lin(hex_colour):
    c = np.array([int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ramp(stops, v):
    out = np.broadcast_to(lin(stops[0][1]), (*v.shape, 3)).copy()
    for (a, _), (b, colour) in zip(stops, stops[1:]):
        out += (lin(colour) - out) * step(a, b, v)[..., None]
    return out


def mix(a, b, t):
    return a + (np.asarray(b) - a) * t[..., None]


# --- noise and bubbles ----------------------------------------------------------------------------
def cloud(h, w, size, power=2.2, stretch=1.0, seed=0):
    """Soft noise, about -1..1, seamless on every side. size: its largest shapes, px."""
    r = np.random.default_rng(seed)
    fy, fx = np.fft.fftfreq(h)[:, None] * stretch, np.fft.rfftfreq(w)[None, :]
    f = np.hypot(fy, fx)
    amp = 1 / (1 / size ** 2 + f * f) ** (power / 2)
    amp[0, 0] = 0
    out = np.fft.irfft2(np.fft.rfft2(r.standard_normal((h, w))) * amp, s=(h, w))
    return out / (2.2 * out.std())


def warp(img, dx, dy, wrap=True):
    y, x = np.mgrid[0:img.shape[0], 0:img.shape[1]].astype(np.float32)
    return ndimage.map_coordinates(img, [y + dy, x + dx], order=1, mode="grid-wrap" if wrap else "nearest")


def bubbles(shape, count, radius, density, seed, pack=0.9):
    """Drawn one by one: the height of each dome, and how much of a rim a pixel is. radius: (smallest, largest) px,
    many small ones and few large ones. density: 0..1, where they are."""
    r = np.random.default_rng(seed)
    h, w = shape
    dome, rim, taken = np.zeros(shape, np.float32), np.zeros(shape, np.float32), np.zeros(shape, bool)
    sizes = np.sort(radius[0] * (radius[1] / radius[0]) ** (r.random(count) ** 2.4))[::-1]
    for size, y, x, chance, squash in zip(sizes, r.random(count) * h, r.random(count) * w, r.random(count), r.uniform(0.88, 1.12, count)):
        yi, xi = int(y), int(x)
        if chance > density[yi, xi] or taken[yi, xi]:
            continue
        k = int(np.ceil(size * 1.15)) + 1
        y0, y1, x0, x1 = max(0, yi - k), min(h, yi + k + 1), max(0, xi - k), min(w, xi + k + 1)
        yy, xx = np.mgrid[y0:y1, x0:x1]
        d = np.hypot((yy - y) * squash, (xx - x) / squash) / size
        inside = np.sqrt(np.clip(1 - d * d, 0, 1)) * size
        dome[y0:y1, x0:x1] = np.maximum(dome[y0:y1, x0:x1], inside)
        rim[y0:y1, x0:x1] = np.maximum(rim[y0:y1, x0:x1], np.exp(-((d - 0.92) / max(0.1, 0.5 / size)) ** 2) * np.clip(size / 2, 0.35, 1))
        taken[y0:y1, x0:x1] |= d < pack
    return dome, rim


def normals(height, strength=1.0):
    """A tangent-space normal map from a height in px: x to the right, y up."""
    dy, dx = np.gradient(height * strength)
    n = np.dstack([-dx, dy, np.ones_like(height)])
    return n / np.linalg.norm(n, axis=2, keepdims=True)


# --- the print, unrolled onto the drink's side --------------------------------------------------------
def outlines(d, steps=12):
    """An SVG path (absolute M L H V C Q Z) as polygons."""
    size = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "Q": 4}
    polys, cur, i, cmd = [], np.zeros(2), 0, ""
    tokens = re.findall(r"[MLHVCQZ]|-?[\d.]+(?:e-?\d+)?", d)
    while i < len(tokens):
        if tokens[i].isalpha():
            cmd = tokens[i]
            i += 1
            if cmd == "Z":
                continue
        n = [float(v) for v in tokens[i:i + size[cmd]]]
        i += size[cmd]
        if cmd == "M":
            cur, cmd = np.array(n), "L"
            polys.append([cur])
            continue
        if cmd in "HV":
            pts = [np.array((n[0], cur[1]) if cmd == "H" else (cur[0], n[0]))]
        elif cmd == "L":
            pts = [np.array(n)]
        else:
            p, pts = [cur, *(np.array(n[k:k + 2]) for k in range(0, len(n), 2))], []
            for k in range(1, steps + 1):
                q, t = p, k / steps
                while len(q) > 1:
                    q = [a + (b - a) * t for a, b in zip(q, q[1:])]
                pts.append(q[0])
        polys[-1].extend(pts)
        cur = pts[-1]
    return polys


def print_mask(angle, z):
    """1 where the white print is, for angles (degrees from the logo) and heights (cm)."""
    svg = (ROOT / "brand" / "print" / "cup-iced-print.svg").read_text()
    x, y, s, ox, oy = map(float, re.search(
        r'id="logo".*?translate\((\S+) (\S+)\) rotate\(\S+\) scale\((\S+)\) translate\((\S+) (\S+)\)', svg).groups())
    px = 200  # per cm
    left, top, wide, high = -4, -47.054, 8, 5
    sheet = np.zeros((high * px, wide * px), bool)
    for ident, d in re.findall(r'<path (?:id="([\w-]+)" )?d="([^"]+)"', svg):
        letter = np.zeros_like(sheet)
        for poly in outlines(d):
            pts = [((p + (ox, oy)) * s + (x, y)) if ident else p for p in poly]
            im = Image.new("1", (wide * px, high * px))
            ImageDraw.Draw(im).polygon([((a - left) * px, (b - top) * px) for a, b in pts], fill=1)
            letter ^= np.asarray(im)
        sheet |= letter
    fx, fy = np.vectorize(g.ICED.flat)(angle, (z - g.WALL_Z0) / (g.WALL_Z1 - g.WALL_Z0))
    return ndimage.map_coordinates(sheet.astype(np.float32), [(-fy - top) * px, (fx - left) * px], order=1, cval=0)


# --- the side of an iced drink: W x SIDE_H, z up is row 0 ------------------------------------------------
def side_grid(h, w):
    z = g.BREW[0] + (g.BREW[1] - g.BREW[0]) * (((h - 0.5 - np.arange(h)) / h) - g.PAD) / (1 - 2 * g.PAD)
    turn = (np.arange(w) + 0.5) / w
    return np.broadcast_to(z[:, None], (h, w)), np.broadcast_to(turn[None, :], (h, w))


def sinking(h, w, seconds=1.0):
    """Matcha poured on milk: the heavier green sinks in plumes. Vorticity and stream function on a grid that
    closes around the cup; returns the share of matcha, 0..1."""
    z, _ = side_grid(h, w)
    edge = 7.5 + 0.34 * cloud(1, w, w / 9, 1.3, seed=3)[0] + 0.24 * cloud(1, w, w / 44, 0.9, seed=4)[0]
    c = step(-0.8, 0.8, z - edge[None, :] + 0.55 * cloud(h, w, h / 12, 1.5, 0.6, seed=5))
    omega = np.zeros((h, w))
    kx = 2 * np.pi * np.fft.rfftfreq(w)
    ky = np.pi * np.arange(1, h + 1) / (h + 1)
    lap = -(2 - 2 * np.cos(ky))[:, None] - (2 - 2 * np.cos(kx))[None, :]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    dt, pull = 1.0, 0.0105 * 384 / h
    for _ in range(int(seconds * 400 * h / 384)):
        psi = fft.idst(np.fft.irfft(np.fft.rfft(fft.dst(omega, type=1, axis=0), axis=1) / -lap, n=w, axis=1), type=1, axis=0)
        u = np.gradient(psi, axis=0)
        v = -(np.roll(psi, -1, 1) - np.roll(psi, 1, 1)) / 2
        back = [yy - v * dt, xx - u * dt]
        c = warped(c, back)
        omega = warped(omega, back)
        # rows go down: heavy fluid pulls towards larger rows
        omega += dt * pull * (np.roll(c, -1, 1) - np.roll(c, 1, 1)) / 2
        omega = ndimage.gaussian_filter(omega, 0.55, mode=("nearest", "wrap")) * 0.998
    return np.clip(c, 0, 1)


def warped(img, at):
    """Follow the flow back: closed around the cup, walls above and below."""
    pad = 2
    wide = np.pad(img, ((0, 0), (pad, pad)), mode="wrap")
    return ndimage.map_coordinates(wide, [at[0], at[1] % img.shape[1] + pad], order=1, mode="nearest")


def ice_hint(h, w, spots):
    """Ice just behind the wall: nothing but soft, short shadows, as on the photos. spots: turn, z, tilt, length."""
    z, turn = side_grid(h, w)
    out = np.zeros((h, w))
    for at, up, tilt, long in spots:
        dx = (((turn - at + 0.5) % 1) - 0.5) * 2 * np.pi * 3.7
        dz = z - up
        a = np.radians(tilt)
        along, across = dx * np.sin(a) + dz * np.cos(a), dx * np.cos(a) - dz * np.sin(a)
        out += np.exp(-(along / long) ** 2 - (across / 0.085) ** 2) + 0.35 * np.exp(-(along / long / 1.5) ** 2 - ((across + 0.22) / 0.26) ** 2)
    return np.clip(out, 0, 1)


def behind_print(side, amount, tint):
    """The print's own soft shadow on what is behind it, so white letters end where they end, on milk too."""
    h, w = side.shape[:2]
    z, turn = side_grid(h, w)
    mask = print_mask((turn - 0.5) * 360, z)
    px = h / (g.BREW[1] - g.BREW[0])  # per cm
    near = ndimage.gaussian_filter(np.roll(mask, int(0.035 * px), 0), 0.05 * px)
    wide = ndimage.gaussian_filter(mask, 0.32 * px)
    shade = np.clip(0.8 * near + 0.7 * wide, 0, 1)
    return side * (1 - (amount[..., None] if np.ndim(amount) else amount) * shade[..., None] * (1 - np.asarray(tint)))


# --- the drinks -----------------------------------------------------------------------------------------
def disc_grid(n):
    """x to the right and y away from the visitor, over the surface's radius."""
    a = ((np.arange(n) + 0.5) / n - 0.5) / (0.5 * (1 - 2 * g.PAD))
    return np.broadcast_to(a[None, :], (n, n)), np.broadcast_to(-a[:, None], (n, n))


def polar(angle, out, r):
    a = np.radians(angle)
    return out * np.sin(a) / r, -out * np.cos(a) / r


def matcha():
    h, w = SIDE_H, W
    small = sinking(h // 2, w // 2, 0.78)
    c = ndimage.zoom(small, 2, order=1)
    # nobody ever sees a whole plume: eddies tear it up as it sinks
    for grain, by in ((5, 0.055), (13, 0.024), (30, 0.010)):
        dx, dy = (ndimage.gaussian_filter(cloud(h, w, h / grain, 2.2, seed=grain * 3 + s), 1.5) * h * by for s in (0, 1))
        c = warped(c, [np.arange(h)[:, None] + dy, np.arange(w)[None, :] + dx])
    # milk is cloudy: what is a little behind the wall is only a haze
    haze = ndimage.gaussian_filter(np.roll(c, w // 3, 1), (h * 0.045, w * 0.02), mode=("nearest", "wrap"))
    near = ndimage.gaussian_filter(c, h * 0.0065, mode=("nearest", "wrap"))
    z, _ = side_grid(h, w)
    # threads drawn down from the green, finer the lower they are
    pull = [ndimage.gaussian_filter(cloud(h, w, h / 5, 2.4, seed=s), 2) * h * 0.035 for s in (16, 17)]
    threads = warp(cloud(h, w, h / 6, 1.9, 0.33, seed=18), pull[0], pull[1])
    # and what falls: fingers of green, wavering on their way down
    comb = np.broadcast_to(cloud(1, w, w / 15, 1.5, seed=19) + 0.45 * cloud(1, w, w / 42, 1.2, seed=20), (h, w))
    waver = ndimage.gaussian_filter(cloud(h, w, h / 4, 2.2, seed=27), 2) * h * 0.05 + cloud(h, w, h / 14, 2.0, seed=28) * h * 0.010
    fingers = warped(comb, [np.broadcast_to(np.arange(h)[:, None], (h, w)), np.arange(w)[None, :] + waver])
    fall = z + 0.95 * fingers * step(9.4, 7.0, z) + 0.45 * threads * step(9.2, 7.4, z)
    broad = 0.45 * step(4.6, 8.9, fall) + 0.55 * step(5.9, 7.9, fall)
    c = 0.13 * near + 0.17 * haze + 0.70 * broad
    c = 1 - (1 - c) * (0.25 + 0.75 * step(9.6, 7.8, z))
    fine = cloud(h, w, h / 9, 2.4, seed=11)
    depth = step(5.6, 9.6, z + 0.5 * cloud(h, w, h / 4, 2.6, seed=12))
    green = ramp([(0, "#84a058"), (0.5, "#648640"), (1, "#4c6e2c")], np.clip(depth + 0.10 * fine, 0, 1))
    milk = ramp([(0, "#e7e2d6"), (1, "#eeebe1")], np.clip(0.5 + 0.35 * cloud(h, w, h / 3, 2.6, seed=13) + 0.1 * step(4, 1, z), 0, 1))
    # turbid mixing: a little matcha already colours a lot of milk, pale and yellowish first
    k = np.clip(c * (0.93 + 0.07 * step(4, 8, z)), 0, 1)
    pale = lin("#cdd6ad")
    side = np.where((k < 0.35)[..., None], mix(milk, pale, np.clip(k / 0.35, 0, 1) ** 1.25), mix(np.broadcast_to(pale, milk.shape), green, step(0.3, 1.0, k)))
    # the froth, seen through the wall
    froth = step(10.42, 10.8, z + 0.14 * cloud(h, w, h / 10, 1.8, seed=14))
    dome, rim = bubbles((h, w), 9000, (1.2, 5), froth * 0.9, 15)
    side = mix(side, lin("#a3b45c"), froth * 0.92)
    side *= (1 + (0.22 * rim - 0.13 * (dome > 0.6)) * froth)[..., None]
    side *= 1 - 0.34 * ice_hint(h, w, [(0.375, 9.15, 8, 0.34), (0.645, 8.9, -14, 0.3), (0.80, 8.5, 10, 0.4), (0.2, 8.7, -8, 0.4), (0.60, 6.2, 24, 0.24)])[..., None]
    side = behind_print(side, step(0.6, 0.15, k) * 0.8 + 0.2, lin("#9da57c"))

    # the surface: fine froth, darker where it is thin, drawn out in swirls
    n = W
    x, y = disc_grid(n)
    r = np.hypot(x, y)
    a = 1.1 * np.exp(-r * 1.4)
    swirl = [ndimage.gaussian_filter(cloud(n, n, n / 5, 2.4, seed=s), 3) * n * 0.05 for s in (21, 22)]
    thin = warp(cloud(n, n, n / 7, 1.7, seed=23), swirl[0] * 1.5 + a * n * 0.08, swirl[1] * 1.5)
    patch = np.clip(0.60 + 0.27 * thin + 0.13 * cloud(n, n, n / 3, 2.6, seed=26), 0, 1)
    colour = ramp([(0, "#7c9640"), (0.4, "#98ab4d"), (0.75, "#aaba60"), (1, "#bdc87c")], patch)
    many = np.clip(0.35 + 0.95 * patch, 0, 1) * step(1.03, 0.98, r)
    dome, rim = bubbles((n, n), 60000, (1.5, 6.5), many, 24)
    large, large_rim = bubbles((n, n), 7000, (4.5, 19), step(0.80, 0.97, r) * 0.7 + 0.05 * step(0.2, 0.7, patch), 25)
    colour *= (1 + 0.42 * rim - 0.26 * np.clip(dome / 3, 0, 1) * (1 - rim))[..., None]
    colour = mix(colour, lin("#7d9440"), np.clip(large / 9, 0, 1) * 0.45 * (1 - large_rim))
    colour *= (1 + 0.42 * large_rim)[..., None]
    colour = mix(colour, lin("#74903a"), step(0.955, 0.985, r) * 0.6)
    height = 0.8 * np.minimum(dome, 5) + 0.8 * large + 4 * ndimage.gaussian_filter(patch, 6)
    return side, colour, np.zeros((h, w)), ndimage.gaussian_filter(height, 0.6)


def rose():
    h, w = SIDE_H, W
    z, _ = side_grid(h, w)
    # the foam lies on the latte: an uneven edge, blushing into it
    sway = 0.17 * cloud(1, w, w / 6, 1.8, seed=31)[0][None, :]
    curl = warp(cloud(h, w, h / 7, 1.9, 1.2, seed=32), cloud(h, w, h / 8, 2.4, seed=33) * h * 0.05, cloud(h, w, h / 8, 2.4, seed=34) * h * 0.04)
    at = z - g.ROSE_FOAM + sway + 0.17 * curl
    latte = ramp([(0, "#b98b69"), (0.5, "#c69a78"), (1, "#d3ab8b")],
                 np.clip(0.5 + 0.3 * curl + 0.22 * cloud(h, w, h / 2.5, 2.8, 1.6, seed=35) - 0.16 * step(4, 0.5, z), 0, 1))
    side = mix(latte, lin("#d9a596"), step(-1.15, -0.1, at) * 0.75)
    foam = ramp([(0, "#e6a5ab"), (0.35, "#edb7bd"), (1, "#f3c9ce")], np.clip(0.28 * at + 0.12 * cloud(h, w, h / 6, 2, seed=36), 0, 1))
    k = step(-0.10, 0.13, at)
    side = mix(side, foam, k)
    # wisps of foam hanging into the coffee
    side = mix(side, lin("#e0aca3"), step(0.35, 1.2, curl + 0.5) * step(-1.3, -0.15, at) * (1 - k) * 0.55)
    many = k * np.clip(0.35 + 0.5 * cloud(h, w, h / 5, 1.8, seed=37), 0.08, 0.9)
    dome, rim = bubbles((h, w), 14000, (1.0, 4.2), many, 38)
    pits, pit_rim = bubbles((h, w), 5200, (1.0, 3.6), step(-0.12, 0.1, at) * step(1.3, 0.1, at) * np.clip(0.6 * cloud(h, w, h / 3, 1.6, seed=39), 0, 1), 40)
    side *= (1 + 0.10 * rim - 0.07 * np.clip(dome / 2, 0, 1))[..., None]
    side = mix(side, lin("#bd7f80"), np.clip(pits / 2, 0, 1) * 0.55 * (1 - 0.6 * pit_rim))
    side *= 1 - 0.36 * ice_hint(h, w, [(0.365, 7.5, 6, 0.3), (0.655, 7.95, -20, 0.34), (0.40, 9.3, -6, 0.22), (0.79, 7.4, 14, 0.4), (0.17, 7.8, -10, 0.4), (0.575, 9.5, 40, 0.13)])[..., None]
    side = behind_print(side, 0.55, lin("#a07f68"))

    n = W
    x, y = disc_grid(n)
    r = np.hypot(x, y)
    top = g.BREW_R
    under = np.zeros((n, n))
    for angle, out, size, _ in g.ROSE_BUMPS:
        px, py = polar(angle, out, top)
        under += np.exp(-(np.hypot(x - px, y - py) * top / size) ** 2 * 1.9)
    drift = [ndimage.gaussian_filter(cloud(n, n, n / 5, 2.4, seed=s), 3) * n * 0.06 for s in (41, 42)]
    soft = warp(cloud(n, n, n / 6, 1.9, seed=43), *drift)
    lumps = cloud(n, n, n / 16, 2.3, seed=44)
    colour = ramp([(0, "#eebfc5"), (0.5, "#f5d2d6"), (1, "#fbe6e7")], np.clip(0.62 + 0.26 * soft + 0.12 * lumps - 0.34 * under, 0, 1))
    many = np.clip(0.66 + 0.35 * soft, 0.15, 1) * step(1.03, 0.98, r)
    dome, rim = bubbles((n, n), 60000, (1.5, 5.5), many, 45)
    # open bubbles: together in places, and at the wall
    groups = np.clip(1.6 * cloud(n, n, n / 6, 1.8, seed=46) - 0.45, 0, 1)
    pits, pit_rim = bubbles((n, n), 13000, (2.5, 11), groups * 0.9, 47)
    large, large_rim = bubbles((n, n), 7000, (4.5, 20), step(0.80, 0.97, r) * 0.75, 48)
    colour *= (1 + 0.10 * rim - 0.14 * np.clip(dome / 2.8, 0, 1) * (1 - rim))[..., None]
    colour = mix(colour, lin("#dba39c"), np.clip(pits / 4.5, 0, 1) * 0.72 * (1 - pit_rim))
    colour = mix(colour, lin("#df9ea6"), np.clip(large / 9, 0, 1) * 0.72 * (1 - large_rim))
    colour *= (1 + 0.14 * np.maximum(pit_rim, large_rim))[..., None]
    height = 0.75 * dome - 0.75 * pits + 1.1 * large + 2.4 * ndimage.gaussian_filter(lumps, 5) + 2.5 * ndimage.gaussian_filter(soft, 8)
    return side, colour, np.zeros((h, w)), ndimage.gaussian_filter(height, 0.6)


def chocolate(n=1024):
    x, y = disc_grid(n)
    r = np.hypot(x, y)
    top = g.sip_radius(g.SIP)
    drift = [ndimage.gaussian_filter(cloud(n, n, n / 5, 2.4, seed=s), 3) * n * 0.06 for s in (51, 52)]
    marble = warp(cloud(n, n, n / 6, 1.9, seed=53), drift[0] * 2, drift[1] * 2)
    colour = ramp([(0, "#2c130a"), (0.55, "#3b1b0f"), (1, "#532a17")], np.clip(0.45 + 0.42 * marble, 0, 1))
    # the marshmallows melt: a cream halo that runs out into the chocolate
    near = np.full((n, n), 9.0)
    for (angle, out), size, high, tilt, _ in g.MALLOWS:
        px, py = polar(angle, out, top)
        reach = size * (0.94 if abs(tilt[0]) < 45 else 0.84)
        near = np.minimum(near, np.hypot(x - px, y - py) * top - reach)
    ragged = near + 0.10 * warp(cloud(n, n, n / 14, 1.8, seed=54), drift[0], drift[1]) + 0.05 * cloud(n, n, n / 40, 1.6, seed=55)
    melt = step(0.17, -0.06, ragged)
    colour = mix(colour, lin("#7a4b30"), step(0.34, 0.03, ragged) * 0.45)
    colour = mix(colour, lin("#d9b99a"), melt * 0.8)
    wall = step(0.90, 0.985, r + 0.03 * cloud(n, n, n / 12, 1.8, seed=56))
    colour = mix(colour, lin("#80502f"), wall * 0.75)
    many = np.clip(0.8 * step(0.4, 0.02, ragged) + 0.9 * wall + 0.05 * np.clip(marble, 0, 1), 0, 1) * step(1.03, 0.99, r)
    dome, rim = bubbles((n, n), 22000, (1.0, 5.5), many, 57)
    colour *= (1 + 0.75 * rim - 0.2 * np.clip(dome / 3, 0, 1) * (1 - rim))[..., None]
    height = 0.4 * dome + 2.0 * ndimage.gaussian_filter(melt, 5) + 1.5 * ndimage.gaussian_filter(marble, 9)
    return colour, ndimage.gaussian_filter(height, 0.7)


# --- the drops on a cold cup -----------------------------------------------------------------------------
DEW = 1024
DEW_HIGH = 9.5  # px: the white of the picture
DEW_TOP = 12.7  # cm: the picture covers the front half of the cup (the back mirrors it), 0 to here


def dew(n=DEW):
    """How high the drops stand (square root, so the small ones keep their form); the page's shader reads their slope
    from it. Denser around the cold drink, none on the letters; big ones have cleared the wall around them."""
    r = np.random.default_rng(9)
    z = DEW_TOP * (n - 0.5 - np.arange(n)) / n
    angle = ((np.arange(n) + 0.5) / n - 0.5) * 180
    zz, aa = np.broadcast_to(z[:, None], (n, n)), np.broadcast_to(angle[None, :], (n, n))
    letters = print_mask(aa, zz)
    letters = np.maximum(letters, letters[:, ::-1])  # the other cup wears it mirrored
    px = n / DEW_TOP
    clear = ndimage.gaussian_filter(ndimage.grey_dilation(letters, int(0.16 * px) | 1), 0.05 * px)
    around = ndimage.gaussian_filter(letters, 0.7 * px)
    cold = step(0.35, 1.6, zz) * step(11.9, 10.2, zz)
    density = cold * (0.12 + 0.88 * np.clip(0.45 + 1.0 * cloud(n, n, n / 5, 2, seed=61), 0, 1)) * (0.5 + 0.5 * step(3.0, 8.5, zz)) * np.clip(1 - 1.5 * around, 0.12, 1) * (clear < 0.02)
    height, free = np.zeros((n, n)), np.ones((n, n), bool)
    # a circle on the cup is wider in the picture at the narrow foot: 180 degrees are pi * r cm
    count = 21000
    sizes = np.sort(0.013 * (0.115 / 0.013) ** (r.random(count) ** 5.0))[::-1] * px  # radius
    for size, y, x, chance in zip(sizes, r.random(count) * n, r.random(count) * n, r.random(count)):
        if chance > density[int(y), int(x)] or not free[int(y), int(x)]:
            continue
        wide = size * DEW_TOP / (np.pi * g.brew_radius(z[int(y)]))
        k = int(max(size, wide) * 1.9) + 2
        y0, y1, x0, x1 = max(0, int(y) - k), min(n, int(y) + k + 1), max(0, int(x) - k), min(n, int(x) + k + 1)
        yy, xx = np.mgrid[y0:y1, x0:x1]
        turn = np.arctan2(yy - y, xx - x)
        wobble = 1 + 0.07 * np.sin(turn * 2 + x) + 0.05 * np.sin(turn * 3 + y)
        # heavier ones hang: longer and fuller at the bottom
        sag = np.clip(size / px / 0.12, 0, 1) * 0.3
        d = np.hypot((xx - x) / wide * (1 + sag * 0.5 * np.clip((y - yy) / size, -1, 1)), (yy - y) / size / (1 + sag * (yy > y))) / wobble
        cap = np.sqrt(np.clip(1 - d * d, 0, 1)) * size
        height[y0:y1, x0:x1] = np.maximum(height[y0:y1, x0:x1], cap)
        free[y0:y1, x0:x1] &= d > 1.2 + 0.35 * (size > 0.07 * px)
    return np.sqrt(np.clip(ndimage.gaussian_filter(height, 0.4) / DEW_HIGH, 0, 1))


# --- out -------------------------------------------------------------------------------------------------
def save(path, rgb, **options):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, method=6, **options)
    print(f"{path.relative_to(ROOT)}  {path.stat().st_size / 1024:.0f} KB")


def main(only):
    for name, paint in (("iced-matcha", matcha), ("iced-rose", rose)):
        if only and name not in only:
            continue
        side, top, side_h, top_h = paint()
        save(OUT / f"{name}.webp", srgb(np.vstack([top, side])), quality=95)
        n = np.vstack([normals(top_h, 0.5), normals(side_h)])
        save(OUT / f"{name}-normal.webp", n * 0.5 + 0.5, quality=95)
    if not only or "hot-chocolate" in only:
        colour, height = chocolate()
        save(OUT / "hot-chocolate.webp", srgb(colour), quality=95)
        save(OUT / "hot-chocolate-normal.webp", normals(height, 0.45) * 0.5 + 0.5, quality=95)
    if not only or "dew" in only:
        save(SHIPPED / "cup-dew.webp", np.repeat(dew()[..., None], 3, axis=2), quality=86)


if __name__ == "__main__":
    main(sys.argv[1:])
