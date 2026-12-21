"""Build the ichi cups in Blender (5.2+), from geometry.py and brand/print/.

In Blender's Python console, or through the Blender MCP:

    import runpy; cups = runpy.run_path("<repo>/scripts/cups/build.py")
    cups["build"]()                   (textures.py first) adds the cups to the open scene, or replaces them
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
# A layer is a closed slice of the cup. The layers of a drink share one picture (textures.py), so the blend is
# soft although they are two objects.
PICTURES = ROOT / "brand" / "blender" / "textures"  # textures.py paints them, bake_ice() adds the ice's
SKIN = 0.012  # cm: the drink reaches the plastic; in a real cup the wall between them is not seen


def ramp(stops, v):
    """A colour from [(value, "#hex"), ...], eased between the stops, in linear light."""
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if v <= b:
            return Vector(linear(ca)[:3]).lerp(Vector(linear(cb)[:3]), smoothstep(a, b, v))
    return Vector(linear(stops[-1][1])[:3])


def wisps(p, scale=0.5, octaves=4):
    """Soft cloud, about -1..1, stretched sideways like milk that has not mixed yet."""
    return noise.fractal(Vector((p.x * scale, p.y * scale, p.z * scale * 1.9)), 0.9, 2.1, octaves)


def layer(name, material, z0, z1, segments, rows, rings=0, bumps=()):
    """A slice of the drink from z0 to z1 (cm), out to the wall. rings > 0: its top is the drink's surface, which
    climbs the wall in a thin meniscus. bumps: (angle, out, radius, height) where something under it pushes it up.
    Its UVs lie on the drink's one picture (geometry.py): the side unrolled, the surface from above."""
    wall = inset(CUP, SKIN)
    side = [(radius_at(wall, z), z) for z in (z0 + (z1 - z0) * k / rows for k in range(rows + 1))]
    if z0 == g.BREW[0]:  # the foot's rounded corner
        r = side[0][0]
        side = [(r - 0.16, z0), (r - 0.05, z0 + 0.03), (r - 0.005, z0 + 0.1), *side[1:]]
    r = side[-1][0]
    if rings:
        assert abs(r - g.BREW_R) < 0.02, r
        side.append((radius_at(wall, z1 + 0.085), z1 + 0.085))
        top = [(r - 0.035, z1 + 0.05), (r - 0.09, z1 + 0.016)] + [((r - 0.17) * (1 - k / rings), z1) for k in range(rings + 1)]
    else:
        top = [(r * 0.5, z1), (0, z1)]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    lathe(bm, [(0, z0), *side, *top], segments, start=math.pi)
    bm.verts.index_update()
    edge = 1 + len(side) * segments  # the first vertex of the top
    for face in bm.faces:
        ids = [loop.vert.index for loop in face.loops]
        flat = max(ids) >= edge or min(ids) == 0
        columns = {(k - 1) % segments for k in ids if 0 < k < edge}
        for loop, k in zip(face.loops, ids):
            p = loop.vert.co / CM
            if flat:
                loop[uv].uv = g.disc_uv(p.x, p.y, r)
            else:
                i = (k - 1) % segments
                loop[uv].uv = g.side_uv((segments if i == 0 and columns == {0, segments - 1} else i) / segments, p.z)
    for v in bm.verts:
        p = v.co / CM
        if rings and p.z > z1 - 1e-4 and math.hypot(p.x, p.y) < r - 0.1:
            for angle, out, size, height in bumps:
                a = math.radians(angle)
                d = math.hypot(p.x - out * math.sin(a), p.y + out * math.cos(a)) / size
                v.co.z += height * math.exp(-d * d * 1.6) * CM
    return new_object(name, bm, material, sharp=70)


# angle, cm out and cm up of the middle, size, turn (degrees). Ice floats: most of each cube is under the matcha, where
# nothing is seen of it but the soft shadows in the picture. Only what stands out is made
MATCHA_ICE = [((16, 2.0, 11.16), 2.25, (29, 17, 34)), ((95, 2.6, 10.98), 2.0, (-13, 26, 100)),
              ((160, 1.7, 11.2), 2.2, (20, -24, 205)), ((236, 2.45, 11.08), 2.25, (-22, 13, 250)),
              ((306, 2.45, 10.82), 1.85, (15, 11, 318)), ((66, 0.35, 10.66), 1.7, (-10, -14, 12))]


def matcha_ice(material, cuts=11, below=0.1):
    """Cubes that have been in a drink for a while: no two sides parallel, no sharp edge, faces a little hollow."""
    wall = inset(CUP, 0.1)
    rng = random.Random(4)
    bm = bmesh.new()
    for n, ((angle, out, up), size, turn) in enumerate(MATCHA_ICE):
        centre = Vector((out * math.sin(math.radians(angle)), -out * math.cos(math.radians(angle)), up))
        cube = bmesh.new()
        bmesh.ops.create_cube(cube, size=2.0)
        bmesh.ops.subdivide_edges(cube, edges=cube.edges, cuts=cuts, use_grid_fill=True)
        spin = Euler([math.radians(a) for a in turn]).to_matrix()
        stretch = [rng.uniform(0.84, 1.08) for _ in range(3)]
        taper = [rng.uniform(-0.17, 0.17) for _ in range(6)]
        hollow = [rng.uniform(0.02, 0.10) for _ in range(6)]
        soft = rng.uniform(0.26, 0.36)
        seed = Vector((n * 7.3, n * 3.1, 2.0))
        for v in cube.verts:
            p = v.co.copy()
            core = Vector([max(soft - 1, min(1 - soft, c)) for c in p])
            off = p - core
            q = core + (off.normalized() * soft if off.length > 1e-6 else off)
            for k in range(3):
                a, b = p[(k + 1) % 3], p[(k + 2) % 3]
                q[k] *= 1 - hollow[k + 3 * (p[k] > 0)] * max(0, 1 - a * a) * max(0, 1 - b * b) * (abs(p[k]) > 0.99)
            q = Vector([q[k] * stretch[k] * (1 + taper[k] * q[(k + 1) % 3] + taper[k + 3] * q[(k + 2) % 3]) for k in range(3)])
            q += q.normalized() * (0.085 * noise.noise(q * 1.3 + seed) + 0.03 * noise.noise(q * 3.4 + seed))
            q = spin @ (q * size / 2) + centre
            r, limit = math.hypot(q.x, q.y), radius_at(wall, min(q.z, 12.2))
            if r > limit:
                q.x, q.y = q.x * limit / r, q.y * limit / r
            v.co = q * CM
        bmesh.ops.delete(cube, geom=[f for f in cube.faces if all(v.co.z < (g.BREW[1] - below) * CM for v in f.verts)], context="FACES")
        mesh = bpy.data.meshes.new("cube")
        cube.to_mesh(mesh)
        cube.free()
        bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    return new_object("ice", bm, material, sharp=180)


def chocolate(material, segments=96, rings=22):
    r = g.sip_radius(g.SIP)
    z = g.SIP
    profile = [(r - 0.02, z - 0.5), (r + 0.025, z + 0.1), (r - 0.02, z + 0.05), (r - 0.08, z + 0.014)]
    profile += [((r - 0.17) * (1 - k / rings), z) for k in range(rings + 1)]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    lathe(bm, profile, segments)
    for face in bm.faces:
        for loop in face.loops:
            loop[uv].uv = g.disc_uv(loop.vert.co.x / CM, loop.vert.co.y / CM, r, tall=2)
    return new_object("chocolate", bm, material, sharp=70)


def marshmallows(material, segments=32, steps=5):
    """Six soft cylinders, half sunk and starting to melt: they sag, and spread where they touch the chocolate."""
    sip = g.SIP
    bm = bmesh.new()
    for (angle, out), r, h, turn, up in g.MALLOWS:
        soft = rounded([(0, -h / 2), (r, -h / 2), (r, h / 2), (0, h / 2)], 0.47, steps=steps)
        flat = r * 0.36
        soft = [(0, -h / 2), (flat, -h / 2), *soft[1:-1], (flat, h / 2), (flat / 2, h / 2 - 0.012), (0, h / 2 - 0.02)]
        soft = [p for k, p in enumerate(soft) if k == 0 or (Vector(p) - Vector(soft[k - 1])).length > 1e-3]
        one = bmesh.new()
        lathe(one, soft, segments)
        a = math.radians(angle)
        middle = Vector((out * math.sin(a), -out * math.cos(a), sip + up))
        spin = Euler([math.radians(t) for t in turn]).to_matrix()
        for v in one.verts:
            p = v.co / CM
            bulge = 1 + 0.05 * math.cos(p.z / h * math.pi) + 0.05 * noise.noise(p * 1.2 + Vector((angle, 0, 0)))
            p = Vector((p.x * bulge * 1.05, p.y * bulge * 0.96, p.z * (0.95 + 0.06 * noise.noise(p + Vector((0, angle, 0))))))
            p = spin @ p
            p.z *= 0.94 if p.z > 0 else 1  # its own weight
            p += middle
            # the foot runs out into the drink, unevenly
            line = math.exp(-((p.z - sip) / 0.13) ** 2) * (0.07 + 0.07 * noise.noise(p * 2.1 + Vector((3, angle, 0))))
            side = Vector((p.x - middle.x, p.y - middle.y, 0))
            v.co = (p + side.normalized() * max(0, line) if side.length > 0.1 else p) * CM
        bmesh.ops.delete(one, geom=[f for f in one.faces if all(v.co.z < (sip - 0.14) * CM for v in f.verts)], context="FACES")
        mesh = bpy.data.meshes.new("mallow")
        one.to_mesh(mesh)
        one.free()
        bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    ob = new_object("marshmallows", bm, material, sharp=180)
    light = open_sky(ob)

    def colour(v):
        p = v.co / CM
        wet = smoothstep(sip + 0.42, sip + 0.02, p.z + 0.13 * wisps(p, 1.5))
        c = Vector(linear("#fdf7ee")[:3]).lerp(Vector(linear("#e4c3a2")[:3]), 0.8 * wet)
        c = c.lerp(Vector(linear("#a8744f")[:3]), 0.8 * smoothstep(sip + 0.12, sip - 0.02, p.z))
        # light goes through a marshmallow: its shaded parts are warm, not grey
        k = light[v.index]
        return Vector((c.x * (0.62 + 0.38 * k), c.y * (0.50 + 0.50 * k), c.z * (0.42 + 0.58 * k)))
    return shaded(ob, [colour(v) for v in ob.data.vertices])


def open_sky(ob, rays=40, reach=1.6):
    """How much light from above reaches each vertex past the others, 0..1."""
    rng = random.Random(5)
    tree = BVHTree.FromPolygons([v.co for v in ob.data.vertices], [tuple(p.vertices) for p in ob.data.polygons])
    ways = []
    while len(ways) < rays:
        d = Vector([rng.uniform(-1, 1) for _ in range(3)])
        if 0.1 < d.length < 1:
            ways.append(d.normalized())
    out = []
    for v in ob.data.vertices:
        seen = total = 0.0
        for d in ways:
            w = d.dot(v.normal)
            if w <= 0.05:
                continue
            total += w
            if d.z > -0.1 and tree.ray_cast(v.co + v.normal * 0.02 * CM, d, reach * CM)[0] is None:
                seen += w
        out.append(seen / max(total, 1e-6))
    return out


def cocoa(material, mallows, count=420):
    """A light dusting: fine flat grains lying on the marshmallows and the chocolate."""
    rng = random.Random(3)
    tree = BVHTree.FromPolygons([v.co for v in mallows.data.vertices], [tuple(p.vertices) for p in mallows.data.polygons])
    bm = bmesh.new()
    r = g.sip_radius(g.SIP) - 0.25
    for _ in range(count):
        a, out = rng.uniform(0, math.tau), r * math.sqrt(rng.random())
        x, y = out * math.sin(a), -out * math.cos(a)
        if noise.noise(Vector((x * 0.7, y * 0.7, 4))) < rng.uniform(-0.55, 0.25):  # shaken, not sprayed
            continue
        hit, normal, _, _ = tree.ray_cast(Vector((x * CM, y * CM, (g.SIP + 3) * CM)), Vector((0, 0, -1)))
        if hit is None or hit.z < (g.SIP + 0.12) * CM:  # it has dissolved in the chocolate
            continue
        size = 0.007 * CM * (2.8 ** (rng.random() ** 1.6))
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0, matrix=Matrix.Translation(hit)
                                   @ normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
                                   @ Matrix.Rotation(rng.uniform(0, 6), 4, "Z")
                                   @ Matrix.Diagonal((size * rng.uniform(0.8, 1.7), size, size * 0.5, 1)))
    return new_object("cocoa", bm, material, sharp=180)


# --- the ice's picture ------------------------------------------------------------------------------------
# three.js does not draw clear ice inside a clear cup, so Cycles looks through it once, from where the visitor
# stands: what the ice bends towards them (matcha, froth, its own far edges, cracks, bubbles) is baked onto its skin.
# Its shine is not: that moves with the light and is added on the page. Only plain colours go in and raw light comes
# out (a float image, no view transform, no picture read by Cycles), so colour management has no part in it.
def bake_ice(size=1024, samples=64):
    import numpy as np
    scene = bpy.data.scenes.new("bake-ice")
    window = bpy.context.window
    before = window.scene if window else None
    if window:
        window.scene = scene
    made = []

    def put(ob):
        scene.collection.objects.link(ob)
        made.append(ob)
        return ob

    def glow(name, build_nodes=None, colour="#ffffff", strength=1.0):
        """A surface that shows its own colour, whatever the light: no noise, and no caustics to wait for."""
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        nodes.clear()
        end, light = nodes.new("ShaderNodeOutputMaterial"), nodes.new("ShaderNodeEmission")
        light.inputs[0].default_value, light.inputs[1].default_value = linear(colour), strength
        links.new(light.outputs[0], end.inputs[0])
        if build_nodes:
            build_nodes(nodes, links, light, end)
        return mat

    glass = bpy.data.materials.new("bake-glass")
    glass.use_nodes = True
    shader = next(n for n in glass.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    for key, value in {"Base Color": (0.97, 0.99, 0.96, 1), "Roughness": 0.03, "IOR": 1.31, "Transmission Weight": 1.0}.items():
        shader.inputs[key].default_value = value
    ob = put(matcha_ice(glass))
    top = g.BREW[1] * CM

    # under the surface the matcha lies against the ice: a second, slightly larger skin around the whole cubes
    def under(nodes, links, light, end):
        place, up, tone = nodes.new("ShaderNodeNewGeometry"), nodes.new("ShaderNodeSeparateXYZ"), nodes.new("ShaderNodeValToRGB")
        low = nodes.new("ShaderNodeMapRange")
        low.inputs[1].default_value, low.inputs[2].default_value = top - 1.5 * CM, top
        links.new(place.outputs["Position"], up.inputs[0])
        links.new(up.outputs[2], low.inputs[0])
        links.new(low.outputs[0], tone.inputs[0])
        tone.color_ramp.elements[0].color, tone.color_ramp.elements[1].color = linear("#435a24"), linear("#8ca052")
        links.new(tone.outputs[0], light.inputs[0])
    whole = put(matcha_ice(glow("bake-under", under), below=9))
    for v in whole.data.vertices:
        v.co += v.normal * 0.02 * CM
    cut = bmesh.new()
    cut.from_mesh(whole.data)
    bmesh.ops.bisect_plane(cut, geom=[*cut.verts, *cut.edges, *cut.faces], plane_co=(0, 0, top), plane_no=(0, 0, 1), clear_outer=True)
    cut.to_mesh(whole.data)
    cut.free()

    # the froth around the cubes, with holes where they stand
    solid = matcha_ice(glass, below=9)
    tree = BVHTree.FromPolygons([v.co for v in solid.data.vertices], [tuple(p.vertices) for p in solid.data.polygons])
    bpy.data.objects.remove(solid)
    froth = bmesh.new()
    bmesh.ops.create_grid(froth, x_segments=150, y_segments=150, size=4.3 * CM)

    def inside(p):
        hits, at = 0, Vector((p.x, p.y, top))
        while hits < 9:
            hit = tree.ray_cast(at, Vector((0, 0, 1)))[0]
            if hit is None:
                break
            hits, at = hits + 1, hit + Vector((0, 0, 1e-5))
        return hits % 2 == 1
    bmesh.ops.delete(froth, geom=[f for f in froth.faces if inside(f.calc_center_median())], context="FACES")
    for v in froth.verts:
        v.co.z = top
    put(new_object("bake-froth", froth, glow("bake-froth", colour="#a4b459")))

    # cracks: thin, bright, broken sheets inside each cube; and a small cloud of air in its heart
    def broken(cover, soft):
        def nodes_(nodes, links, light, end):
            clear, blend, grain, tone = (nodes.new(n) for n in ("ShaderNodeBsdfTransparent", "ShaderNodeMixShader", "ShaderNodeTexNoise", "ShaderNodeMapRange"))
            grain.inputs["Scale"].default_value, grain.inputs["Detail"].default_value = 110, 5
            tone.inputs[1].default_value, tone.inputs[2].default_value = cover, cover + soft
            tone.inputs[4].default_value = 0.42
            links.new(grain.outputs[0], tone.inputs[0])
            links.new(tone.outputs[0], blend.inputs[0])
            links.new(clear.outputs[0], blend.inputs[1])
            links.new(light.outputs[0], blend.inputs[2])
            links.new(blend.outputs[0], end.inputs[0])
        return nodes_
    rng = random.Random(8)
    sheets, air = bmesh.new(), bmesh.new()
    for (angle, out, up), size_, turn in MATCHA_ICE:
        centre = Vector((out * math.sin(math.radians(angle)), -out * math.cos(math.radians(angle)), up + 0.1))
        for _ in range(3):
            grid = bmesh.ops.create_grid(sheets, x_segments=9, y_segments=9, size=0.5)["verts"]
            spin = Euler([rng.uniform(0, 6.28) for _ in range(3)]).to_matrix()
            wide = size_ * rng.uniform(0.3, 0.55)
            move = Vector([rng.uniform(-0.22, 0.22) * size_ for _ in range(3)])
            for v in grid:
                v.co.z = 0.12 * noise.noise(v.co * 3 + move * 5)
                v.co = (spin @ (v.co * wide) + centre + move) * CM
        for _ in range(16):
            at = centre + Vector([rng.gauss(0, 0.16) * size_ for _ in range(3)])
            bmesh.ops.create_icosphere(air, subdivisions=2, radius=rng.uniform(0.008, 0.032) * CM, matrix=Matrix.Translation(at * CM))
    put(new_object("bake-cracks", sheets, glow("bake-cracks", broken(0.54, 0.22), "#eef3dc", 1.0), sharp=180))
    put(new_object("bake-air", air, glow("bake-air", None, "#dbe5bd", 0.9), sharp=180))

    # the room: soft boxes left and right, a bright ceiling, the cup's pale wall around
    world = bpy.data.worlds.new("bake-room")
    world.use_nodes = True
    next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (*(Vector(linear("#8f9a72")[:3])), 1)
    scene.world = world
    for (x, y, z), wide, high, power in (((-9, -7, 19), 5, 12, 2.4), ((10, -3, 18), 6, 12, 1.5), ((0, 6, 22), 14, 6, 1.6)):
        card = bmesh.new()
        bmesh.ops.create_grid(card, x_segments=1, y_segments=1, size=0.5)
        turn = (Vector((0, 0, 11.6)) - Vector((x, y, z))).to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.transform(card, matrix=Matrix.Translation(Vector((x, y, z)) * CM) @ turn @ Matrix.Diagonal((wide * CM, high * CM, 1, 1)), verts=card.verts)
        put(new_object("bake-card", card, glow("bake-card", None, "#ffffff", power)))

    eye = bpy.data.objects.new("bake-eye", bpy.data.cameras.new("bake-eye"))
    put(eye)
    away, aim, up_ = 1.35, Vector((0, 0, 11.4 * CM)), math.radians(26)
    eye.location = aim + Vector((0, -math.cos(up_) * away, math.sin(up_) * away))
    eye.rotation_euler = (aim - eye.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = eye

    # unwrap, then bake raw light and, beside it, where each texel is
    with bpy.context.temp_override(scene=scene, view_layer=scene.view_layers[0], active_object=ob, object=ob,
                                   selected_objects=[ob], selected_editable_objects=[ob]):
        view = scene.view_layers[0]
        for other in made:
            other.select_set(other is ob, view_layer=view)
        view.objects.active = ob
        unwrap(ob, view)
        scene.render.engine = "CYCLES"
        scene.cycles.device, scene.cycles.samples = "CPU", samples
        scene.cycles.max_bounces, scene.cycles.transmission_bounces, scene.cycles.transparent_max_bounces = 16, 16, 24
        scene.cycles.use_denoising = False
        scene.view_settings.view_transform = "Standard"
        bake = scene.render.bake
        bake.view_from, bake.margin, bake.use_clear = "ACTIVE_CAMERA", 12, True
        bake.use_pass_glossy = False
        out = {}
        for kind in ("COMBINED", "POSITION"):
            image = bpy.data.images.new(f"bake-{kind}", size, size, float_buffer=True, is_data=True)
            node = glass.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = image
            glass.node_tree.nodes.active = node
            scene.cycles.samples = samples if kind == "COMBINED" else 1
            bpy.ops.object.bake(type=kind)
            data = np.empty(size * size * 4, np.float32)
            image.pixels.foreach_get(data)
            out[kind] = data.reshape(size, size, 4)[..., :3].astype(np.float64)
            glass.node_tree.nodes.remove(node)
            bpy.data.images.remove(image)

    light, place = out["COMBINED"], out["POSITION"] / CM
    # matcha clings to the ice where it stands in it
    up_ = place[..., 2] - g.BREW[1]
    ragged = 0.05 * np.sin(place[..., 0] * 5.1 + 1) * np.sin(place[..., 1] * 4.3) + 0.03 * np.sin(place[..., 0] * 13 + place[..., 1] * 11)
    wet = np.clip(1 - (up_ + ragged) / 0.11, 0, 1) ** 1.5
    known = np.abs(out["POSITION"]).sum(axis=2) > 0
    wet = np.where(known, wet, 0)[..., None]
    light = np.clip(light, 0, 1) * (1 - 0.9 * wet) + np.array(linear("#93a74c")[:3]) * 0.9 * wet
    save_picture(PICTURES / "matcha-ice.webp", light)

    if window:
        window.scene = before
    data = [o.data for o in made]
    for o in made:
        bpy.data.objects.remove(o)
    for d in data:
        if d.users == 0:
            (bpy.data.cameras if isinstance(d, bpy.types.Camera) else bpy.data.meshes).remove(d)
    bpy.data.scenes.remove(scene)
    bpy.data.worlds.remove(world)
    for mat in [m for m in bpy.data.materials if m.name.startswith("bake-")]:
        bpy.data.materials.remove(mat)


def unwrap(ob, view):
    """The same islands for the bake and for the model: the mesh is made the same way both times."""
    view.objects.active = ob
    ob.select_set(True, view_layer=view)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(58), island_margin=0.012, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def save_picture(path, light):
    """Linear light to an sRGB file, encoded here. light: rows from the bottom up, as Blender keeps them."""
    import numpy as np
    h, w = light.shape[:2]
    c = np.clip(light, 0, 1)
    c = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
    image = bpy.data.images.new("picture", w, h, is_data=True)
    image.pixels.foreach_set(np.dstack([c, np.ones((h, w))]).astype(np.float32).ravel())
    image.file_format = "WEBP"
    image.save(filepath=str(path), quality=95)
    bpy.data.images.remove(image)


# --- materials --------------------------------------------------------------------------------------
def linear(hex_colour):
    c = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c] + [1]


def material(name, colour="#ffffff", both_sides=False, image=None, bumps=None, shade=False, **inputs):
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
    if bumps:
        tex, bend = nodes.new("ShaderNodeTexImage"), nodes.new("ShaderNodeNormalMap")
        tex.image = bpy.data.images.load(str(bumps), check_existing=False)
        tex.image.colorspace_settings.name = "Non-Color"
        tex.image.pack()
        mat.node_tree.links.new(tex.outputs["Color"], bend.inputs["Color"])
        mat.node_tree.links.new(bend.outputs["Normal"], shader.inputs["Normal"])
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


def build(bake=False):
    """bake: look through the ice again (Cycles, ~1 min), after a change to it."""
    clear()
    if bake or not (PICTURES / "matcha-ice.webp").exists():
        bake_ice()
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

    def painted(name, **inputs):
        return material(name, image=PICTURES / f"{name}.webp", bumps=PICTURES / f"{name}-normal.webp", **inputs)
    green = painted("iced-matcha", Roughness=0.42)
    pink = painted("iced-rose", Roughness=0.5)
    cubes = material("matcha-ice", image=PICTURES / "matcha-ice.webp", Roughness=0.06)
    dark = painted("hot-chocolate", Roughness=0.09)
    soft = material("marshmallow", shade=True, Roughness=0.72)
    dust = material("cocoa", "#8a5a3a", Roughness=0.95)
    # the page prints the sleeve itself, with a wave that arrives (src/three/drinks): no picture in this file
    blank = material("sleeve", Roughness=0.65)

    def hot_chocolate(low):
        cup = [hot_body(blank, 64, 6), hot_rim(paper, 64, 12), hot_inner(paper, 64)] if low else \
            [hot_body(blank), hot_rim(paper), hot_inner(paper)]
        mallows = marshmallows(soft, *((22, 4) if low else (40, 7)))
        return [*cup, chocolate(dark, *((64, 6) if low else (128, 14))), mallows, cocoa(dust, mallows, 300 if low else 700)]

    def clear_cup(low):
        return [iced_cup(lite, 64, thin=True), lid(lite, 160, thin=True), iced_print(white, 5, 0.4)] if low else \
            [iced_cup(pet), lid(pet), iced_print(white)]

    # as many sides as the cup, so the drink never pokes through the plastic
    def iced_rose(low):
        n = 64 if low else 128
        return [*clear_cup(low), layer("latte", pink, g.BREW[0], g.ROSE_FOAM, n, 8 if low else 16),
                layer("foam", pink, g.ROSE_FOAM, g.BREW[1], n, 5 if low else 10, 12 if low else 26, g.ROSE_BUMPS)]

    def iced_matcha(low):
        n = 64 if low else 128
        frozen = matcha_ice(cubes)  # one mesh for both: its picture is baked on it
        return [*clear_cup(low), layer("milk", green, g.BREW[0], g.MATCHA_SPLIT, n, 8 if low else 14),
                layer("matcha", green, g.MATCHA_SPLIT, g.BREW[1], n, 8 if low else 16, 6 if low else 12), frozen]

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
    # the ice's islands, laid out as they were for the bake
    for name in ("iced_matcha", "iced_matcha_lite"):
        coll = bpy.data.collections[name]
        coll.hide_viewport = False
        view = bpy.context.view_layer
        for ob in bpy.data.objects:
            ob.select_set(False)
        view.update()
        unwrap(coll.objects[f"{name}:ice"], view)
        coll.hide_viewport = True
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
