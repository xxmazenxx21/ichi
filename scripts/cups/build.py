"""Build the ichi cups in Blender (5.2+), from geometry.py and brand/print/.

In Blender's Python console, or through the Blender MCP:

    import runpy; cups = runpy.run_path("<repo>/scripts/cups/build.py")
    cups["build"]()                   adds the cups to the open scene, or replaces them
    cups["export"]("/some/folder")    raw GLBs; scripts/cups/export.sh compresses them

Four collections: hot (shown), iced_empty, iced_drink, iced_lite (hidden). Blender wants unique names, so here an
object is called "hot:cup_body"; in its GLB it is just "cup_body". Everything is in metres, the
logo faces -Y (+Z in the GLB, towards a three.js camera) and the cup stands on 0.
"""
import math
import random
import re
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "cups"))
sys.dont_write_bytecode = True
sys.modules.pop("geometry", None)
import geometry as g  # noqa: E402

PRINT = ROOT / "brand" / "print"
CM = 0.01
PET = 0.04  # wall thickness, cm
RISE = g.ICED_H - 11  # everything above the print's wall keeps its size and moves with the height
SETS = ("hot", "iced_empty", "iced_drink", "iced_lite")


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


def hot_rim(material, segments=128):
    w, h = 0.2, g.HOT_LIP / 2
    r, z = g.HOT_R_RIM - w, g.HOT_H - h
    ring = [(r + w * math.cos(a), z + h * math.sin(a)) for a in (k / 24 * math.tau for k in range(25))]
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
    """Write a grey per vertex; the material multiplies its colour by it (COLOR_0 in the GLB)."""
    attr = ob.data.color_attributes.new("shade", "FLOAT_COLOR", "POINT")
    for v, c in zip(ob.data.vertices, attr.data):
        g_ = value(v.co) if callable(value) else value[v.index]
        c.color = (g_, g_, g_, 1)
    return ob


# place around the cup (degrees, cm out, cm up), size, turn (degrees). Ice floats: five at the top,
# three under them against the wall. None behind the print, none as high as the lid.
CUBES = [((34, 2.4, 9.1), 2.2, (10, -8, 20)), ((107, 2.42, 9.3), 2.15, (-12, 10, 123)),
         ((181, 2.65, 9.0), 2.3, (9, 12, 170)), ((252, 2.42, 9.25), 2.15, (-11, 8, 268)),
         ((325, 2.6, 9.15), 2.25, (12, 9, 308)), ((78, 2.8, 7.15), 2.1, (14, 10, 70)),
         ((-84, 2.8, 7.0), 2.15, (-12, 16, -70)), ((172, 2.75, 6.9), 2.0, (12, -14, 8))]


def ice(material, cuts=13):
    """Rounded cubes in one mesh. They are opaque on purpose: three.js draws the clear cup from a
    picture of the opaque objects, so glassy ice inside it would not be drawn at all. The light
    edges and darker faces of real ice are in the vertex shade instead."""
    wall = inset(CUP, 0.05)
    rng = random.Random(1)
    bm = bmesh.new()
    shades = []
    for (angle, out, up), size, turn in CUBES:
        centre = Vector((out * math.sin(math.radians(angle)), -out * math.cos(math.radians(angle)), up + RISE))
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
            shades.append(0.58 + 0.42 * smoothstep(0.55, 0.97, near) + cloud * (1 - near))
        mesh = bpy.data.meshes.new("cube")
        cube.to_mesh(mesh)
        cube.free()
        bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    return shaded(new_object("ice", bm, material, sharp=180), [min(1.0, v) for v in shades])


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
    made = {
        "hot": [hot_body(wrap), hot_rim(paper), hot_inner(paper)],
        "iced_empty": [iced_cup(pet), lid(pet), iced_print(white)],
        "iced_drink": [iced_cup(pet), lid(pet), iced_print(white), drink(coffee), ice(frozen)],
        "iced_lite": [iced_cup(lite, 64, thin=True), lid(lite, 160, thin=True), iced_print(white, 5, 0.4),
                      drink(coffee, 64), ice(frozen, 8)],
    }
    for name in SETS:
        coll = bpy.data.collections.new(name)
        scene.collection.children.link(coll)
        coll.hide_viewport = coll.hide_render = name != "hot"  # all four stand on the same spot
        for ob in made[name]:
            ob.name = f"{name}:{re.sub(r'[.]\d+$', '', ob.data.name)}"
            ob.data.name = ob.name
            coll.objects.link(ob)
    return {ob.name: sum(len(p.vertices) - 2 for p in ob.data.polygons) for obs in made.values() for ob in obs}


def export(folder):
    """One raw GLB per collection, with the plain object names."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    files = {"hot": "cup-hot", "iced_empty": "cup-iced-empty", "iced_drink": "cup-iced-drink",
             "iced_lite": "cup-iced-lite"}
    for name, file in files.items():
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
