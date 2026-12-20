"""Build the ichi cups in Blender (5.2+), from geometry.py and brand/print/.

In Blender's Python console, or through the Blender MCP:

    import runpy; cups = runpy.run_path("<repo>/scripts/cups/build.py")
    cups["build"]()                   adds the cups to the open scene, or replaces them
    cups["export"]("/some/folder")    raw GLBs; scripts/cups/export.sh compresses them

One collection per GLB (SETS; only "hot" is shown): the plain cups, then the three signature drinks, each with
a lite version for low-end phones. Blender wants unique names, so here an object is called "hot:cup_body"; in
its GLB it is just "cup_body". Everything is in metres, the logo faces -Y (+Z in the GLB, towards a three.js
camera) and the cup stands on 0. Every layer of a signature drink is its own object, so the page moves them one by one.
"""
import math
import random
import re
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "cups"))
sys.dont_write_bytecode = True
sys.modules.pop("geometry", None)
import geometry as g  # noqa: E402

PRINT = ROOT / "brand" / "print"
CM = 0.01
PET = 0.04  # wall thickness, cm
RISE = g.ICED_H - 11  # everything above the print's wall keeps its size and moves with the height
SETS = {  # collection -> its file in public/models
    "hot": "cup-hot", "iced_empty": "cup-iced-empty", "iced_drink": "cup-iced-drink", "iced_lite": "cup-iced-lite",
    "hot_chocolate": "cup-hot-chocolate", "hot_chocolate_lite": "cup-hot-chocolate-lite",
    "iced_rose": "cup-iced-rose", "iced_rose_lite": "cup-iced-rose-lite",
    "iced_matcha": "cup-iced-matcha", "iced_matcha_lite": "cup-iced-matcha-lite",
}


# --- profiles: lists of (radius, z) in cm -------------------------------------------------------
def rounded(points, radius, steps=3):
    """Round every inner corner of a profile. radius: one number, or one per corner."""
    out = [points[0]]
    for i in range(1, len(points) - 1):
        a, b, c = (Vector(points[j]) for j in (i - 1, i, i + 1))
        r = radius[i - 1] if isinstance(radius, (list, tuple)) else radius
        r = min(r, (a - b).length * 0.48, (c - b).length * 0.48)
        p, q = b + (a - b).normalized() * r, b + (c - b).normalized() * r
        for k in range(steps + 1):
            t = k / steps
            out.append(tuple((1 - t) ** 2 * p + 2 * t * (1 - t) * b + t * t * q))
    return [*out, points[-1]]


def inset(profile, d):
    """Move a profile d cm to its left (inwards, for a profile that runs from the base up)."""
    out = []
    for i, p in enumerate(profile):
        a, b = Vector(profile[max(i - 1, 0)]), Vector(profile[min(i + 1, len(profile) - 1)])
        t = (b - a).normalized()
        out.append((max(p[0] - t.y * d, 0.0), p[1] + t.x * d))
    return out


def radius_at(profile, z):
    """The outermost radius of a profile at a height (only its rising part counts)."""
    best = 0.0
    for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
        if min(z0, z1) <= z <= max(z0, z1) and z0 != z1:
            best = max(best, r0 + (r1 - r0) * (z - z0) / (z1 - z0))
    return best


CUP = rounded(
    [(0, 0.34), (2.3, 0.34), (2.62, 0), (2.99, 0), (3.03, 0.5), (3.12, 0.58), (3.2, 1.36),
     (g.WALL_R0, g.WALL_Z0 - 0.02), (g.WALL_R1, g.WALL_Z1 + 0.02), (4.17, RISE + 8.87),
     (4.25, RISE + 9.72), (4.37, RISE + 9.83), (4.44, RISE + 10.72), (4.58, RISE + 11 - PET),
     (4.8, RISE + 11 - PET), (g.ICED_R_LIP - PET, RISE + 10.84)],
    [0.1, 0.08, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.1, 0.1, 0.06], steps=2)

KNURL = (4.14, 4.58)  # the fine ring on the lid
LID = rounded(
    [(0, 11.07), (1.08, 11.07), (1.2, 11.16), (2.9, 11.16), (3.02, 11.03), (3.6, 11.03), (3.86, 11.21),
     (4.1, 11.2), (4.62, 11.2), (4.7, 11.25), (4.9, 11.25), (4.99, 11.12), (5.02, 10.86),
     (5.05, 10.56), (5.13, 10.4)],
    [0.05, 0.05, 0.04, 0.05, 0.1, 0.08, 0.02, 0.02, 0.04, 0.09, 0.06, 0.08, 0.05], steps=2)


# --- meshes ------------------------------------------------------------------------------------
def new_object(name, bm, material, sharp=38):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.set_sharp_from_angle(angle=math.radians(sharp))
    mesh.materials.append(material)
    return bpy.data.objects.new(name, mesh)


def lathe(bm, profile, segments, shape=None, start=0.0):
    """Turn a profile (cm) around z. Points on the axis become one vertex. Returns the rows.
    Faces look to the right of the profile's direction: outwards, from the base up."""
    rows = []
    for r, z in profile:
        if r < 1e-6:
            rows.append([bm.verts.new((0, 0, z * CM))])
            continue
        row = []
        for i in range(segments):
            a = start + i / segments * math.tau
            rr, zz = shape(r, z, i, a) if shape else (r, z)
            row.append(bm.verts.new((rr * math.sin(a) * CM, -rr * math.cos(a) * CM, zz * CM)))
        rows.append(row)
    for low, high in zip(rows, rows[1:]):
        if len(low) == len(high) == 1:
            continue
        for i in range(segments):
            j = (i + 1) % segments
            if len(low) == 1:
                bm.faces.new((low[0], high[j], high[i]))
            elif len(high) == 1:
                bm.faces.new((low[i], low[j], high[0]))
            else:
                bm.faces.new((low[i], low[j], high[j], high[i]))
    return rows


def hot_body(material, segments=128, rows=10):
    """The printed sleeve. Its UVs are the flat pattern itself, so the artwork lands undistorted."""
    c = g.HOT
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    profile = [(c.r0 + (c.r1 - c.r0) * k / rows, c.z0 + (c.z1 - c.z0) * k / rows) for k in range(rows + 1)]
    lathe(bm, profile, segments, start=math.radians(c.seam))
    bm.verts.index_update()
    for face in bm.faces:
        wraps = {loop.vert.index % segments for loop in face.loops} == {0, segments - 1}
        for loop in face.loops:
            k, i = divmod(loop.vert.index, segments)
            i = segments if wraps and i == 0 else i
            loop[uv].uv = g.hot_uv(c.seam + i / segments * 360, k / rows)
    return new_object("cup_body", bm, material)


def hot_rim(material, segments=128, around=24):
    w, h = 0.2, g.HOT_LIP / 2
    r, z = g.HOT_R_RIM - w, g.HOT_H - h
    ring = [(r + w * math.cos(a), z + h * math.sin(a)) for a in (k / around * math.tau for k in range(around + 1))]
    bm = bmesh.new()
    lathe(bm, ring, segments)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    return new_object("cup_rim", bm, material)


def hot_inner(material, segments=128):
    """The white inner cup. It stands out under the sleeve as the bottom band; the sleeve's cut
    paper edge is here too, so the print stays a one-material object."""
    top = g.HOT_H - g.HOT_LIP / 2
    outside = rounded([(0, 0.8), (2.86, 0.8), (2.88, 0), (g.HOT_R_BASE, 0), (3.1, g.WRAP_Z0 + 0.1)],
                      [0.06, 0.04, 0.05])
    inside = rounded([(4.1, top), (2.86, 0.9), (0, 0.9)], [0.18], steps=5)
    edge = rounded([(3.06, g.WRAP_Z0 + 0.05), (3.12, g.WRAP_Z0 - 0.045), (3.215, g.WRAP_Z0 - 0.045),
                    (g.WRAP_R0, g.WRAP_Z0)], [0.02, 0.025])
    bm = bmesh.new()
    for profile in (outside, inside, edge):
        lathe(bm, profile, segments)
    return new_object("cup_inner", bm, material)


def iced_cup(material, segments=128, thin=False):
    """thin: one skin instead of a closed wall (the low-end version)."""
    bm = bmesh.new()
    lathe(bm, CUP if thin else CUP + inset(CUP, PET)[::-1], segments)
    if not thin:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    return new_object("cup_body", bm, material)


def lid(material, segments=240, thin=False, teeth=40):
    per = segments // teeth

    def shape(r, z, i, _):
        if KNURL[0] < r < KNURL[1]:  # fine radial ribs
            return r, z + (0.022 if i % 2 else 0)
        if r > 4.9 and z < 10.95:  # the dents that grip the cup's lip
            across = max(0.0, 1 - abs((i % per) - per / 2) / (per * 0.22))
            along = max(0.0, 1 - abs(z - 10.72) / 0.2)
            return r - 0.085 * min(1, across * 1.6) * min(1, along * 1.8), z
        return r, z

    # rows for the ring and the dents, put in where the plain profile passes them
    ring = [(KNURL[0] + 0.01, 11.2), (KNURL[1] - 0.01, 11.2)]
    skirt = [(5.02 + 0.03 * k / 4, 10.9 - 0.36 * k / 4) for k in range(5)]
    inner = [p for p in LID if p[0] <= 4.11]
    crown = [p for p in LID if p[0] > 4.11 and p[1] > 10.91]
    hem = [p for p in LID if p[0] > 4.11 and p[1] < 10.53]
    outside = (inner + ring + crown + skirt + hem)[::-1]  # skirt to centre: it faces out and up
    skin = outside
    if not thin:
        under = [(r, z - PET) if r < 4.75 else (r - PET, z - PET * (z > 11)) for r, z in outside[::-1]]
        skin = outside + under + outside[:1]
    bm = bmesh.new()
    lathe(bm, skin, segments, shape)
    if not thin:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    for turn in (0.35, 0.35 + math.pi / 2):  # the straw's cross cut, raised like the mould leaves it
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, 11.078 * CM))
                              @ Matrix.Rotation(turn, 4, "Z")
                              @ Matrix.Diagonal((0.95 * CM, 0.035 * CM, 0.03 * CM, 1)))
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, RISE * CM))
    return new_object("lid", bm, material)


# --- the white print: the SVG's own outlines, laid on the cone as a mesh ---------------------------
def outlines(d, steps=10):
    """An SVG path (absolute M L H V C Q Z, which is all print.py and the logo use) as polygons."""
    tokens = re.findall(r"[MLHVCQZ]|-?[\d.]+(?:e-?\d+)?", d)
    polys, cur, i, cmd = [], Vector((0, 0)), 0, ""
    size = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "Q": 4}
    while i < len(tokens):
        if tokens[i].isalpha():
            cmd = tokens[i]
            i += 1
            if cmd == "Z":
                continue
        n = [float(v) for v in tokens[i:i + size[cmd]]]
        i += size[cmd]
        if cmd == "M":
            cur = Vector(n)
            polys.append([cur])
            cmd = "L"
            continue
        if cmd in "HV":
            pts = [Vector((n[0], cur.y) if cmd == "H" else (cur.x, n[0]))]
        elif cmd == "L":
            pts = [Vector(n)]
        else:
            p = [cur, *(Vector(n[k:k + 2]) for k in range(0, len(n), 2))]
            pts = []
            for k in range(1, steps + 1):
                q, t = p, k / steps
                while len(q) > 1:
                    q = [a.lerp(b, t) for a, b in zip(q, q[1:])]
                pts.append(q[0])
        polys[-1].extend(pts)
        cur = pts[-1]
    for poly in polys:
        if (poly[0] - poly[-1]).length < 1e-6:
            poly.pop()
    return polys


def iced_print(material, steps=10, strip=0.2):
    svg = (PRINT / "cup-iced-print.svg").read_text()
    x, y, turn, s, ox, oy = map(float, re.search(
        r'id="logo".*?translate\((\S+) (\S+)\) rotate\((\S+)\) scale\((\S+)\) translate\((\S+) (\S+)\)',
        svg).groups())
    assert abs(turn) < 1e-9
    curve = bpy.data.curves.new("print", "CURVE")
    curve.dimensions, curve.fill_mode = "2D", "BOTH"
    for ident, d in re.findall(r'<path (?:id="([\w-]+)" )?d="([^"]+)"', svg):
        for poly in outlines(d, steps):
            if ident:
                poly = [Vector(((p.x + ox) * s + x, (p.y + oy) * s + y)) for p in poly]
            spline = curve.splines.new("POLY")
            spline.points.add(len(poly) - 1)
            for point, p in zip(spline.points, poly):
                point.co = (p.x, -p.y - 30, 0, 1)
            spline.use_cyclic_u = True
    flat = bpy.data.objects.new("print-flat", curve)
    bpy.context.scene.collection.objects.link(flat)
    bpy.context.view_layer.update()
    bm = bmesh.new()
    bm.from_mesh(flat.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh())
    bpy.data.objects.remove(flat)
    bpy.data.curves.remove(curve)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    edge = max(abs(v.co.x) for v in bm.verts)
    for k in range(-int(edge / strip), int(edge / strip) + 1):  # narrow strips follow the curve
        bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(k * strip, 0, 0),
                               plane_no=(1, 0, 0), dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    for v in bm.verts:
        v.co = Vector(g.ICED.wrap(v.co.x, v.co.y + 30, off=0.015)) * CM
    bm.normal_update()
    for face in bm.faces:
        if face.normal.y > 0:
            face.normal_flip()
    return new_object("print", bm, material, sharp=180)


# --- what is in the cup --------------------------------------------------------------------------
FILL = RISE + 9.2  # cm


def drink(material, segments=96):
    wall = inset(CUP, 0.1)
    top = next(i for i, p in enumerate(wall) if p[0] > 3.5 and p[1] > FILL)
    r = radius_at(wall, FILL)
    side = [p for p in wall[:top] if p[1] < FILL - 0.02]
    surface = [(r, FILL + 0.05), (r - 0.06, FILL + 0.012), (r - 0.18, FILL), (r * 0.5, FILL), (0, FILL)]
    bm = bmesh.new()
    lathe(bm, side + surface, segments)
    # milk below, coffee above: a grey ramp, so the material's colour alone sets the drink
    return shaded(new_object("drink", bm, material, sharp=50),
                  lambda p: 0.66 + 0.34 * smoothstep(FILL - 0.6, 2.5, p.z / CM))


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def shaded(ob, value):
    """Write a grey or a linear colour per vertex; the material multiplies its own by it (COLOR_0 in the GLB)."""
    attr = ob.data.color_attributes.new("shade", "FLOAT_COLOR", "POINT")
    for v, c in zip(ob.data.vertices, attr.data):
        g_ = value(v.co) if callable(value) else value[v.index]
        c.color = (*g_[:3], 1) if hasattr(g_, "__len__") else (g_, g_, g_, 1)
    return ob


# place around the cup (degrees, cm out, cm up), size, turn (degrees). Ice floats: five at the top,
# three under them against the wall. None behind the print, none as high as the lid.
CUBES = [((34, 2.4, 9.1), 2.2, (10, -8, 20)), ((107, 2.42, 9.3), 2.15, (-12, 10, 123)),
         ((181, 2.65, 9.0), 2.3, (9, 12, 170)), ((252, 2.42, 9.25), 2.15, (-11, 8, 268)),
         ((325, 2.6, 9.15), 2.25, (12, 9, 308)), ((78, 2.8, 7.15), 2.1, (14, 10, 70)),
         ((-84, 2.8, 7.0), 2.15, (-12, 16, -70)), ((172, 2.75, 6.9), 2.0, (12, -14, 8))]


def ice(material, cuts=13, cubes=CUBES, colour=None, lift=RISE, gap=0.05):
    """Rounded cubes in one mesh. They are opaque on purpose: three.js draws the clear cup from a
    picture of the opaque objects, so glassy ice inside it would not be drawn at all. The light
    edges and darker faces of real ice are in the vertex shade instead.
    colour: (point in cm, shade 0..1) -> linear colour, for ice that takes the drink's tint."""
    wall = inset(CUP, gap)
    rng = random.Random(1)
    bm = bmesh.new()
    shades = []
    for (angle, out, up), size, turn in cubes:
        centre = Vector((out * math.sin(math.radians(angle)), -out * math.cos(math.radians(angle)), up + lift))
        cube = bmesh.new()
        bmesh.ops.create_cube(cube, size=2.0)
        bmesh.ops.subdivide_edges(cube, edges=cube.edges, cuts=cuts, use_grid_fill=True)
        spin = Euler([math.radians(a) for a in turn]).to_matrix()
        wobble = [rng.uniform(0.93, 1.04) for _ in range(3)]
        hollow = [rng.uniform(0.02, 0.07) for _ in range(3)]
        for v in cube.verts:
            # spread the grid towards the edges, round them, then let the faces sink like melting ice
            p = Vector([math.copysign(abs(c) ** 0.8, c) for c in v.co])
            near = sorted(abs(c) for c in p)[1]  # 1 on a cube edge, 0 mid-face
            core = Vector([max(-0.85, min(0.85, c)) for c in p])
            off = p - core
            p = core + (off.normalized() * 0.15 if off.length > 1e-6 else off)
            for k in range(3):
                a, b = p[(k + 1) % 3], p[(k + 2) % 3]
                p[k] *= wobble[k] * (1 - hollow[k] * max(0, 1 - a * a) * max(0, 1 - b * b))
            p = spin @ (p * size / 2) + centre
            r, limit = math.hypot(p.x, p.y), radius_at(wall, p.z)
            if r > limit:  # against the plastic: the cube flattens to the wall
                p.x, p.y = p.x * limit / r, p.y * limit / r
            v.co = p * CM
            cloud = 0.05 * math.sin(4.1 * p.x + 2.3 * p.z) * math.sin(3.7 * p.y - 1.9 * p.z)
            shade = min(1.0, 0.58 + 0.42 * smoothstep(0.55, 0.97, near) + cloud * (1 - near))
            shades.append(colour(p, shade) if colour else shade)
        mesh = bpy.data.meshes.new("cube")
        cube.to_mesh(mesh)
        cube.free()
        bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    return shaded(new_object("ice", bm, material, sharp=180), shades)


# --- the signature drinks ---------------------------------------------------------------------------
# Colours and layers from reference photos of the same drinks; only colours were taken from them.
# A layer is a closed slice of the cup. Where two layers meet both carry the same colour, so the blend is soft
# although they are two objects.
BREW = (0.44, 11.4)  # cm: the drink's floor and its surface, just under the lid


def ramp(stops, v):
    """A colour from [(value, "#hex"), ...], eased between the stops, in linear light."""
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if v <= b:
            return Vector(linear(ca)[:3]).lerp(Vector(linear(cb)[:3]), smoothstep(a, b, v))
    return Vector(linear(stops[-1][1])[:3])


def wisps(p, scale=0.5, octaves=4):
    """Soft cloud, about -1..1, stretched sideways like milk that has not mixed yet."""
    return noise.fractal(Vector((p.x * scale, p.y * scale, p.z * scale * 1.9)), 0.9, 2.1, octaves)


def layer(name, material, z0, z1, colour, segments, rows, rings=0, bumps=()):
    """A slice of the drink from z0 to z1 (cm). rings > 0: its top is the drink's surface, with a meniscus.
    bumps: (angle, out, radius, height) where something under the surface pushes it up."""
    wall = inset(CUP, 0.09)
    side = [(radius_at(wall, z) if z > 0.8 else 2.55 + 0.5 * smoothstep(z0, 0.8, z), z)
            for z in (z0 + (z1 - z0) * k / rows for k in range(rows + 1))]
    r = side[-1][0]
    if rings:
        top = [(r, z1 + 0.06), (r - 0.05, z1 + 0.02)] + [((r - 0.14) * (1 - k / rings), z1) for k in range(rings + 1)]
    else:
        top = [(r * 0.5, z1), (0, z1)]
    bm = bmesh.new()
    lathe(bm, [(0, z0), *side, *top], segments)
    for v in bm.verts:
        p = v.co / CM
        if rings and p.z > z1 - 1e-4 and math.hypot(p.x, p.y) < r - 0.1:
            for angle, out, size, height in bumps:
                a = math.radians(angle)
                d = math.hypot(p.x - out * math.sin(a), p.y + out * math.cos(a)) / size
                v.co.z += height * math.exp(-d * d * 1.6) * CM
    return shaded(new_object(name, bm, material, sharp=50), lambda p: colour(p / CM))


ROSE = 8.6  # cm: the pink foam is the top quarter
ROSE_BUMPS = ((35, 2.2, 1.05, 0.3), (150, 2.0, 1.15, 0.34), (255, 2.35, 1.0, 0.26))


def rose_colour(p):
    z = p.z + 0.16 * wisps(p, 0.8)
    r = math.hypot(p.x, p.y)
    if p.z > BREW[1] - 0.03 and r < 4.1:  # the surface: pale foam, pinker where the ice is under it
        c = Vector(linear("#fbdfe3")[:3])
        for angle, out, size, _ in ROSE_BUMPS:
            a = math.radians(angle)
            d = math.hypot(p.x - out * math.sin(a), p.y + out * math.cos(a)) / size
            c = c.lerp(Vector(linear("#eeb0b9")[:3]), 0.75 * math.exp(-d * d * 2.2))
        return c.lerp(Vector(linear("#f6ccd2")[:3]), max(0, min(1, 0.5 + 0.9 * wisps(p, 0.9))) * 0.45)
    return ramp([(0.4, "#d3a685"), (4, "#cb9f80"), (ROSE - 0.9, "#c99c80"), (ROSE, "#dca79d"),
                 (ROSE + 0.45, "#ecb0b6"), (BREW[1], "#f3c4ca")], z)


# a cube at the wall faces it and is pushed well into it: its whole face flattens on the plastic (a face
# that only just reaches it shows as a thin slit). Under the foam the cubes only push it up
ROSE_ICE = [((-38, 3.4, 8.5), 1.5, (4, 9, -38)), ((47, 3.35, 7.5), 1.5, (-6, -8, 47)),
            ((128, 3.4, 8.2), 1.5, (5, 8, 128)), ((215, 3.35, 7.4), 1.5, (-5, -9, 215)),
            ((150, 2.0, 10.35), 1.7, (14, 10, 25)), ((255, 2.35, 10.3), 1.6, (-16, 12, 60))]


def rose_ice_colour(p, shade):
    drink_ = rose_colour(Vector((p.x, p.y, min(p.z, BREW[1] - 0.1))))
    return drink_ * (0.72 + 0.32 * shade)


MATCHA = 5.6  # cm: where the matcha object ends and the milk object begins; the colours meet around it


def matcha_colour(p):
    r = math.hypot(p.x, p.y)
    if p.z > BREW[1] - 0.03 and r < 4.1:  # the surface: a fine, bright froth, darker swirls
        k = max(0, min(1, 0.5 + 1.1 * wisps(p, 0.45)))
        return Vector(linear("#a9b95a")[:3]).lerp(Vector(linear("#8aa040")[:3]), k * 0.8)
    # the green sinks into the milk in tongues
    z = p.z + 1.15 * wisps(p, 0.34) * smoothstep(9.6, 7.0, p.z) * smoothstep(1.5, 4.5, p.z)
    return ramp([(0.4, "#f3f1ec"), (3.9, "#f5f4ee"), (5.3, "#dfe5cf"), (6.5, "#a3b884"), (7.8, "#6c8a45"),
                 (9.3, "#557434"), (10.3, "#617f3a"), (10.75, "#8ea24e"), (BREW[1], "#a0b058")], z)


MATCHA_ICE = [((20, 1.9, 10.98), 2.1, (24, 18, 30)), ((118, 2.1, 10.85), 2.2, (-10, 14, 110)),
              ((205, 2.0, 10.9), 2.15, (16, -20, 215)), ((292, 2.25, 10.9), 2.1, (-18, 10, 262)),
              ((-36, 3.45, 9.1), 1.6, (4, 9, -36)), ((43, 3.4, 8.4), 1.6, (-6, -8, 43)),
              ((140, 3.4, 8.8), 1.6, (5, 8, 140)), ((222, 3.35, 8.0), 1.6, (-5, -9, 222))]


def matcha_ice_colour(p, shade):
    if p.z < BREW[1] - 0.2:
        return matcha_colour(p) * (0.72 + 0.34 * shade)
    # clear ice standing in matcha: olive through the faces, pale on the edges
    return Vector(linear("#76884a")[:3]).lerp(Vector(linear("#c2d092")[:3]), smoothstep(0.5, 1.05, shade)) * (
        0.82 + 0.18 * smoothstep(BREW[1] - 0.2, BREW[1] + 0.9, p.z))


SIP = g.HOT_H - 1.0  # cm: the hot chocolate stands 1 cm under the rim


def sip_radius(z):
    top = g.HOT_H - g.HOT_LIP / 2
    return 2.86 + (4.1 - 2.86) * (z - 0.9) / (top - 0.9)


def chocolate(material, segments=96, rings=22):
    r = sip_radius(SIP)
    profile = [(r - 0.02, SIP - 0.5), (r + 0.02, SIP + 0.07), (r - 0.06, SIP + 0.025)]
    profile += [((r - 0.16) * (1 - k / rings), SIP) for k in range(rings + 1)]
    bm = bmesh.new()
    lathe(bm, profile, segments)

    def colour(p):
        p = p / CM
        edge = smoothstep(r - 0.75, r - 0.1, math.hypot(p.x, p.y) + 0.35 * wisps(p, 1.1))  # a thin froth at the wall
        c = Vector(linear("#3a1a0f")[:3]).lerp(Vector(linear("#4d2415")[:3]), max(0, min(1, 0.5 + wisps(p, 0.6))))
        return c.lerp(Vector(linear("#7a4527")[:3]), 0.8 * edge)
    return shaded(new_object("chocolate", bm, material, sharp=50), colour)


# angle, cm out, radius, height, tilt and roll in degrees, how far the middle floats above the surface
MALLOWS = [((15, 0.25), 0.92, 1.2, (12, 8, 40), 0.22), ((62, 2.45), 0.95, 1.25, (-16, 14, 75), 0.2),
           ((130, 2.5), 0.9, 1.15, (78, 10, 20), 0.28), ((196, 2.4), 0.96, 1.2, (10, -18, 130), 0.2),
           ((262, 2.5), 0.92, 1.25, (-74, 16, 215), 0.3), ((328, 2.42), 0.94, 1.15, (18, 12, 300), 0.18)]


def marshmallows(material, segments=32, steps=5):
    """Six soft cylinders, a little squashed, half sunk. The chocolate stains them where they touch it."""
    bm = bmesh.new()
    for (angle, out), r, h, turn, up in MALLOWS:
        soft = rounded([(0, -h / 2), (r, -h / 2), (r, h / 2), (0, h / 2)], 0.36, steps=steps)
        soft = [(0, -h / 2), (r * 0.35, -h / 2), *soft[1:-1], (r * 0.35, h / 2), (0, h / 2)]
        one = bmesh.new()
        lathe(one, soft, segments)
        a = math.radians(angle)
        place = Matrix.Translation(Vector((out * math.sin(a), -out * math.cos(a), SIP + up)) * CM)
        spin = Euler([math.radians(t) for t in turn]).to_matrix().to_4x4()
        for v in one.verts:
            p = v.co / CM
            bulge = 1 + 0.05 * math.cos(p.z / h * math.pi) + 0.03 * noise.noise(p * 1.3 + Vector((angle, 0, 0)))
            v.co = Vector((p.x * bulge * 1.04, p.y * bulge * 0.97, p.z * (0.95 + 0.04 * noise.noise(p + Vector((0, angle, 0)))))) * CM
        bmesh.ops.transform(one, matrix=place @ spin, verts=one.verts)
        mesh = bpy.data.meshes.new("mallow")
        one.to_mesh(mesh)
        one.free()
        bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)

    def colour(p):
        p = p / CM
        stain = smoothstep(SIP + 0.32, SIP + 0.02, p.z + 0.12 * wisps(p, 1.6))
        return Vector(linear("#fbf5ec")[:3]).lerp(Vector(linear("#b98a6a")[:3]), 0.85 * stain)
    return shaded(new_object("marshmallows", bm, material, sharp=180), colour)


def cocoa(material, mallows, count=420):
    """A light dusting: flat grains lying on the marshmallows and the chocolate."""
    rng = random.Random(3)
    tree = BVHTree.FromPolygons([v.co for v in mallows.data.vertices], [tuple(p.vertices) for p in mallows.data.polygons])
    bm = bmesh.new()
    r = sip_radius(SIP) - 0.25
    for _ in range(count):
        a, out = rng.uniform(0, math.tau), r * math.sqrt(rng.random())
        x, y = out * math.sin(a), -out * math.cos(a)
        if noise.noise(Vector((x * 0.7, y * 0.7, 4))) < rng.uniform(-0.55, 0.25):  # shaken, not sprayed
            continue
        hit, normal, _, _ = tree.ray_cast(Vector((x * CM, y * CM, (SIP + 3) * CM)), Vector((0, 0, -1)))
        if hit is None or hit.z < SIP * CM:
            hit, normal = Vector((x, y, SIP)) * CM, Vector((0, 0, 1))
        size = rng.uniform(0.013, 0.042) * CM
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0, matrix=Matrix.Translation(hit)
                                   @ normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
                                   @ Matrix.Rotation(rng.uniform(0, 6), 4, "Z")
                                   @ Matrix.Diagonal((size * rng.uniform(0.8, 1.5), size, size * 0.55, 1)))
    return new_object("cocoa", bm, material, sharp=180)


# --- materials --------------------------------------------------------------------------------------
def linear(hex_colour):
    c = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c] + [1]


def material(name, colour="#ffffff", both_sides=False, image=None, shade=False, **inputs):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = linear(colour)
    for key, value in inputs.items():
        shader.inputs[key.replace("_", " ")].default_value = value
    if image:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(image), check_existing=False)
        tex.image.pack()
        tex.location = (-320, 200)
        mat.node_tree.links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    if shade:
        attr, mix = nodes.new("ShaderNodeVertexColor"), nodes.new("ShaderNodeMix")
        attr.layer_name = "shade"
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs[0].default_value = 1
        mix.inputs[7].default_value = linear(colour)
        mat.node_tree.links.new(attr.outputs["Color"], mix.inputs[6])
        mat.node_tree.links.new(mix.outputs[2], shader.inputs["Base Color"])
    mat.use_backface_culling = not both_sides
    return mat


def clear():
    """Remove an earlier build. Cameras, lights and anything else in the file stay."""
    for coll in [c for c in bpy.data.collections if c.name in SETS]:
        for ob in list(coll.objects):
            bpy.data.objects.remove(ob)
        bpy.data.collections.remove(coll)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in [i for i in block if i.users == 0]:
            block.remove(item)


def build():
    clear()
    scene = bpy.context.scene
    scene.unit_settings.system, scene.unit_settings.length_unit = "METRIC", "CENTIMETERS"
    paper = material("paper", "#f4f0e9", Roughness=0.65)
    wrap = material("wrap", image=PRINT / "cup-hot-wrap.png", Roughness=0.65)
    # thin PET: light goes straight through (no volume), only the surface reflects
    pet = material("pet", "#fafafa", both_sides=True, Roughness=0.04, IOR=1.57, Transmission_Weight=1.0)
    lite = material("pet-lite", "#eef1f2", both_sides=True, Roughness=0.1, IOR=1.57, Alpha=0.2)
    # a little light of its own, or the white ink turns as grey as a pale page on its shaded side
    white = material("print", both_sides=True, Roughness=0.5, Emission_Color=(1, 1, 1, 1), Emission_Strength=0.22)
    coffee = material("drink", "#c08a5c", shade=True, Roughness=0.2)
    frozen = material("ice", "#efe0cd", shade=True, Roughness=0.05)
    # the signature drinks: the colours are in the vertices
    liquid = material("liquid", shade=True, Roughness=0.3)
    foam = material("foam", shade=True, Roughness=0.6)
    cubes = material("ice-tinted", shade=True, Roughness=0.06)
    # glossy, but not a mirror: a whole light card in it would turn it grey
    dark = material("chocolate", shade=True, Roughness=0.2, Specular_IOR_Level=0.16)
    soft = material("marshmallow", shade=True, Roughness=0.8)
    dust = material("cocoa", "#5a3018", Roughness=0.95)

    def hot_chocolate(low):
        cup = [hot_body(wrap, 64, 6), hot_rim(paper, 64, 12), hot_inner(paper, 64)] if low else \
            [hot_body(wrap), hot_rim(paper), hot_inner(paper)]
        mallows = marshmallows(soft, *((18, 3) if low else (36, 5)))
        return [*cup, chocolate(dark, *((56, 8) if low else (112, 24))), mallows, cocoa(dust, mallows, 260 if low else 800)]

    def clear_cup(low):
        return [iced_cup(lite, 64, thin=True), lid(lite, 160, thin=True), iced_print(white, 5, 0.4)] if low else \
            [iced_cup(pet), lid(pet), iced_print(white)]

    def iced_rose(low):
        n = 64 if low else 112
        return [*clear_cup(low), layer("latte", liquid, BREW[0], ROSE, rose_colour, n, 18 if low else 36),
                layer("foam", foam, ROSE, BREW[1], rose_colour, n, 10 if low else 18, 12 if low else 26, ROSE_BUMPS),
                ice(cubes, 5 if low else 9, ROSE_ICE, rose_ice_colour, 0, 0.05)]

    def iced_matcha(low):
        n = 72 if low else 128
        return [*clear_cup(low), layer("milk", liquid, BREW[0], MATCHA, matcha_colour, n, 14 if low else 30),
                layer("matcha", liquid, MATCHA, BREW[1], matcha_colour, n, 20 if low else 40, 10 if low else 24),
                ice(cubes, 6 if low else 11, MATCHA_ICE, matcha_ice_colour, 0, 0.05)]

    made = {
        "hot": [hot_body(wrap), hot_rim(paper), hot_inner(paper)],
        "iced_empty": [iced_cup(pet), lid(pet), iced_print(white)],
        "iced_drink": [iced_cup(pet), lid(pet), iced_print(white), drink(coffee), ice(frozen)],
        "iced_lite": [iced_cup(lite, 64, thin=True), lid(lite, 160, thin=True), iced_print(white, 5, 0.4),
                      drink(coffee, 64), ice(frozen, 8)],
        "hot_chocolate": hot_chocolate(False), "hot_chocolate_lite": hot_chocolate(True),
        "iced_rose": iced_rose(False), "iced_rose_lite": iced_rose(True),
        "iced_matcha": iced_matcha(False), "iced_matcha_lite": iced_matcha(True),
    }
    for name in SETS:
        coll = bpy.data.collections.new(name)
        scene.collection.children.link(coll)
        coll.hide_viewport = coll.hide_render = name != "hot"  # they all stand on the same spot
        for ob in made[name]:
            ob.name = f"{name}:{re.sub(r'[.]\d+$', '', ob.data.name)}"
            ob.data.name = ob.name
            coll.objects.link(ob)
    return {ob.name: sum(len(p.vertices) - 2 for p in ob.data.polygons) for obs in made.values() for ob in obs}


def export(folder):
    """One raw GLB per collection, with the plain object names."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    for name, file in SETS.items():
        coll = bpy.data.collections[name]
        hidden, coll.hide_viewport = coll.hide_viewport, False
        obs = list(coll.objects)
        names = [ob.name for ob in obs]
        for ob in bpy.data.objects:
            ob.select_set(False)
        for ob in obs:
            ob.hide_set(False)
            ob.name = ob.data.name = ob.name.split(":")[1]
            ob.select_set(True)
        try:
            bpy.ops.export_scene.gltf(filepath=str(folder / f"{file}.glb"), export_format="GLB",
                                      use_selection=True, export_apply=True, export_yup=True,
                                      export_animations=False, export_image_format="AUTO",
                                      export_vertex_color="MATERIAL")
        finally:
            for ob, full in zip(obs, names):
                ob.name = ob.data.name = full
            coll.hide_viewport = hidden
