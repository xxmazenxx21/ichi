# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools", "uharfbuzz", "skia-pathops"]
# ///
"""Draw the cups' artwork as vectors, then export the hot cup's textures.

    uv run scripts/cups/print.py

Reads  brand/logo/ichi-logo.svg (its paths, untouched), source-assets/fonts/inter.ttf
Writes brand/print/cup-hot-wrap.svg      layers: maroon, wave, logo, slogan (+ a hidden dieline)
       brand/print/cup-hot-wrap.png      2048 x 1024, the full wrap
       brand/print/cup-hot-wave-mask.png 2048 x 1024, the wave alone, white on black
       brand/print/cup-hot-wrap-base.png 2048 x 1024, the wrap without its wave
       brand/print/cup-iced-print.svg    the white print of the clear cup, layers: logo, slogan

Both are flat patterns of a cone (an annular sector), in cm. The wave's edges were traced from the
reference photos after unrolling them onto the cone; the two strips no photo shows (the cup's sides,
about 20 degrees each) are joined by eye. The wave runs on past the seam, so the print closes on itself.
"""
import math
import re
import subprocess
import tempfile
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import OverlapMode, instantiateVariableFont

import geometry as g

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "brand" / "print"
MAROON, MUSTARD, WHITE = "#6e2a16", "#e3a53a", "#ffffff"  # src/index.css: maroon-deep, mustard, white

# One half of the wave each: the left edge going up, then the right edge coming down.
# (degrees around the cup from the logo, height up the sleeve 0..1)
WAVE = [
    [  # from under the logo, up the right side, off the top left of the slogan
        [(-28, -.06), (-11, .02), (8, .104), (32, .19), (56, .2875), (74, .402), (85, .62), (92, .86),
         (98, 1.1)],
        [(120, 1.1), (125, .985), (128.4, .9), (125, .844), (113, .75), (99, .655), (89, .5),
         (79, .34), (67, .278), (56, .215), (48.6, .1), (51.6, .017), (56, -.07)],
    ],
    [  # from under the slogan, up its right side, off the top left of the logo
        [(130, -.06), (150, .033), (182, .16), (214, .269), (238, .348), (250, .425), (259.5, .6),
         (268, .77), (278, .843), (290, .86), (302, .881), (314, .927), (326, .992), (342, 1.1)],
        [(368, 1.1), (350, .996), (326, .871), (302, .735), (290, .684), (279, .643), (268.5, .51),
         (257, .325), (244, .24), (230, .219), (214, .208), (198, .154), (182, .044), (168, -.08)],
    ],
]


def smooth(points):
    """A natural cubic spline through the points (no jump in curvature), as Bezier segments."""
    n = len(points)
    h = [math.dist(a, b) ** 0.5 for a, b in zip(points, points[1:])]
    m = []  # second derivatives, one list per axis
    for v in zip(*points):
        c, d = [0.0] * n, [0.0] * n
        for i in range(1, n - 1):
            w = 2 * (h[i - 1] + h[i]) - h[i - 1] * c[i - 1]
            c[i] = h[i] / w
            d[i] = (6 * ((v[i + 1] - v[i]) / h[i] - (v[i] - v[i - 1]) / h[i - 1]) - h[i - 1] * d[i - 1]) / w
        for i in range(n - 2, 0, -1):
            d[i] -= c[i] * d[i + 1]
        m.append(d)
    out = []
    for i, k in enumerate(h):
        p, q = points[i], points[i + 1]
        c1 = tuple(a + ((b - a) - k * k * (2 * w[i] + w[i + 1]) / 6) / 3 for a, b, w in zip(p, q, m))
        c2 = tuple(b - ((b - a) + k * k * (w[i] + 2 * w[i + 1]) / 6) / 3 for a, b, w in zip(p, q, m))
        out.append((c1, c2, q))
    return out


def art(angle, t):
    x, y = g.HOT.flat(angle, t)
    return g.ART_X + x, g.ART_Y - y


def wave_paths():
    paths = []
    for up, down in WAVE:
        for turn in (-360, 0, 360):  # rolled once more each way: whatever crosses the seam returns
            angles = [a + turn for a, _ in up + down]
            if max(angles) < -97 or min(angles) > 277:
                continue
            a, b = ([art(x + turn, t) for x, t in side] for side in (up, down))
            f = lambda q: f"{q[0]:.3f} {q[1]:.3f}"
            curve = lambda pts: "".join("C" + " ".join(map(f, s)) for s in smooth(pts))
            paths.append(f"M{f(a[0])}{curve(a)}L{f(b[0])}{curve(b)}Z")
    return paths


# --- the slogan: Inter Bold, the brand's slogan face (brand.md 2), set tight -----------------
font_dir = tempfile.TemporaryDirectory()
# overlaps removed: Inter builds its A from two crossing outlines, which Blender would fill as a hole
inter = instantiateVariableFont(TTFont(ROOT / "source-assets/fonts/inter.ttf"), {"opsz": 32, "wght": 700},
                                overlap=OverlapMode.REMOVE)
inter.save(Path(font_dir.name) / "inter-700.ttf")
glyphs, order = inter.getGlyphSet(), inter.getGlyphOrder()
hb_font = hb.Font(hb.Face(hb.Blob.from_file_path(str(Path(font_dir.name) / "inter-700.ttf"))))
CAP = inter["OS/2"].sCapHeight
LINES = ("(COFFEE) COSTS", "LESS THAN THERAPY.")


def set_line(text, tracking=-0.005):
    """[(glyph, x, advance)] in font units, kerned, and the line's width."""
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(hb_font, buf, {"kern": True, "calt": True, "case": True})
    x, out, extra = 0, [], tracking * inter["head"].unitsPerEm
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        out.append((order[info.codepoint], x + pos.x_offset, pos.x_advance))
        x += pos.x_advance + extra
    return out, x - extra


def slogan(cone, origin, angle, t_base, cap, pitch, align):
    """Both lines along the cup's arcs, each letter placed whole: turned, never bent."""
    s, paths = cap / CAP, []
    sets = [set_line(line) for line in LINES]
    widest = max(w for _, w in sets)
    for n, (line, width) in enumerate(sets):
        R = cone.R0 + (cone.R1 - cone.R0) * t_base - n * pitch
        start = -widest / 2 if align == "start" else -width / 2
        mid = math.radians((angle - cone.seam - 180) * cone.k)
        for name, x, adv in line:
            a = mid + (start + x + adv / 2) * s / R
            cx, cy = origin[0] + R * math.sin(a), origin[1] - R * math.cos(a)
            c, n_ = math.cos(a) * s, math.sin(a) * s
            pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.4f}".rstrip("0").rstrip("."))
            glyphs[name].draw(TransformPen(pen, (c, n_, n_, -c, cx - adv / 2 * c, cy - adv / 2 * n_)))
            if pen.getCommands():
                paths.append(pen.getCommands())
    return paths, widest * s


logo_svg = (ROOT / "brand/logo/ichi-logo.svg").read_text()
LOGO = re.findall(r'<path id="(\w+)" d="([^"]+)"', logo_svg)
LOGO_W, LOGO_H = map(float, re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', logo_svg).groups())


def logo(cone, origin, angle, t, width, pad):
    """The official paths under one rigid transform: moved, turned and scaled, never warped."""
    x, y = cone.flat(angle, t)
    s, turn = width / LOGO_W, (angle - cone.seam - 180) * cone.k
    head = (f'<g id="logo" fill="{WHITE}" transform="translate({origin[0] + x:.4f} {origin[1] - y:.4f}) '
            f'rotate({turn:.4f}) scale({s:.6f}) translate({-LOGO_W / 2} {-LOGO_H / 2})">')
    return "\n".join([head, *(f'{pad}  <path id="logo-{i}" d="{d}"/>' for i, d in LOGO), f"{pad}</g>"])


def sector(cone, origin, a0, a1, t0, t1):
    """An annular sector between two cup angles and two heights."""
    def at(a, t):
        x, y = cone.flat(a, t)
        return f"{origin[0] + x:.3f} {origin[1] - y:.3f}"
    r = [cone.R0 + (cone.R1 - cone.R0) * t for t in (t0, t1)]
    return (f"M{at(a0, t1)}A{r[1]:.3f} {r[1]:.3f} 0 0 1 {at(a1, t1)}L{at(a1, t0)}"
            f"A{r[0]:.3f} {r[0]:.3f} 0 0 0 {at(a0, t0)}Z")


def hot_svg():
    o, c = (g.ART_X, g.ART_Y), g.HOT
    bt = g.BLEED / c.slant
    ba = math.degrees(g.BLEED / c.R0) / c.k
    bleed = sector(c, o, c.seam - ba, c.seam + 360 + ba, -bt, 1 + bt)
    words, width = slogan(c, o, 183.5, 0.5325, cap=0.52, pitch=0.70, align="start")
    print(f"hot slogan: {width:.2f} cm wide")
    nl = "\n    "
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {g.ART_W} {g.ART_H}" width="{g.ART_W * 10:g}mm" height="{g.ART_H * 10:g}mm">
  <title>ichi hot cup, 12 oz: the sleeve's flat pattern</title>
  <!-- Written by scripts/cups/print.py. 1 unit = 1 cm. {g.BLEED * 10:g} mm bleed. Show #dieline to see the cut. -->
  <defs><clipPath id="bleed"><path d="{bleed}"/></clipPath></defs>
  <g id="maroon" fill="{MAROON}">
    <path d="{bleed}"/>
  </g>
  <g id="wave" fill="{MUSTARD}" clip-path="url(#bleed)">
    {nl.join(f'<path d="{d}"/>' for d in wave_paths())}
  </g>
  {logo(c, o, 0, 0.466, 5.65, "  ")}
  <g id="slogan" fill="{WHITE}" aria-label="{' '.join(LINES)}">
    {nl.join(f'<path d="{d}"/>' for d in words)}
  </g>
  <g id="dieline" fill="none" stroke="#00aeef" stroke-width="0.03" display="none">
    <path d="{sector(c, o, c.seam, c.seam + 360, 0, 1)}"/>
  </g>
</svg>
'''


def iced_svg():
    """Centred on the front of the wall, apex at 0,0: build.py reads it straight onto the cone."""
    c = g.ICED
    t = 0.505
    top = t + 5.5 * LOGO_H / LOGO_W / 2 / c.slant
    words, width = slogan(c, (0, 0), 0, top + (0.24 + 0.41) / c.slant, cap=0.285, pitch=0.41, align="center")
    print(f"iced slogan: {width:.2f} cm wide")
    nl = "\n    "
    y = -c.flat(0, t)[1]
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 {y - 3:.3f} 8 5" width="80mm" height="50mm">
  <title>ichi iced cup, 12 oz: the white print, flat</title>
  <!-- Written by scripts/cups/print.py. 1 unit = 1 cm. The cone's apex is at 0,0. White on clear. -->
  {logo(c, (0, 0), 0, t, 5.5, "  ")}
  <g id="slogan" fill="{WHITE}" aria-label="{' '.join(LINES)}">
    {nl.join(f'<path d="{d}"/>' for d in words)}
  </g>
</svg>
'''


def export(svg, name, background):
    """2048 px wide with the repo's sharp; the background fills the artboard, so no edge can bleed in."""
    svg = re.sub(r'width="[\d.]+mm" height="[\d.]+mm"', 'width="4096" height="2048"', svg, count=1)
    js = ("const sharp=require('sharp');let b=[];process.stdin.on('data',d=>b.push(d)).on('end',()=>"
          "sharp(Buffer.concat(b)).resize(2048,1024,{fit:'fill'})"
          f".flatten({{background:'{background}'}}).removeAlpha().png({{compressionLevel:9}})"
          f".toFile({str(OUT / name)!r}))")
    subprocess.run(["node", "-e", js], input=svg.encode(), cwd=ROOT, check=True)


OUT.mkdir(parents=True, exist_ok=True)
hot = hot_svg()
(OUT / "cup-hot-wrap.svg").write_text(hot)
(OUT / "cup-iced-print.svg").write_text(iced_svg())
export(hot, "cup-hot-wrap.png", MAROON)
export(re.sub(r'  <g id="wave".*?\n  </g>\n', "", hot, flags=re.S), "cup-hot-wrap-base.png", MAROON)
mask = re.sub(r'  <g id="(maroon|logo|slogan)".*?\n  </g>\n', "", hot, flags=re.S).replace(MUSTARD, WHITE)
export(mask, "cup-hot-wave-mask.png", "#000000")
