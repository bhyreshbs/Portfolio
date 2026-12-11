"""The logo sign on the slat wall above the monitor (Blender 5.3, headless).

  py -I scripts/assets/sign-outline.py      (once, or when the logo changes: writes sign-outline.json)
  blender.exe -b assets-src/blender/workbench/workbench.blend --python scripts/assets/room-sign.py

Builds collection Room_Sign (under Room) and saves the file; run after room-walls.py, which owns the slats it hangs on.
  Sign_Plate      the "b" mark, laser cut from 4 mm steel, matte black powder coat, edges eased 0.6 mm; two pieces
  Sign_Facets     the mark's two grey facets (the notch in the stem, the play triangle) as 0.8 mm satin black inlays,
                  bonded to the face and stopped short of its edge: they read by their sheen, not as bright patches
                  (brushed steel read as white patches, user 2026-12-11)
  Sign_Outline    3 mm matte white acrylic behind the plate, cut 3.5 mm larger all round: a white rim that keeps the
                  mark readable against the slats' stripes (user 2026-12-11)
  Sign_Standoffs  hidden 12 mm studs on the slat centres, holding the plate 22 mm off the slats
No light of its own: the monitor light bar's rear light (BarLight_Wall, which this script moves to the back of the bar
and aims up the slats) washes the wall behind it, so the mark stands dark against a warm-white glow and throws its
shadow up the slats. Its colour is the bar's own (BarLight_Down). Before 2026-12-11 BarLight_Wall sat at
(0.77, 0.115, 0.56), rot x 2.74, 7 W, colour (1, 0.673, 0.461).

Names: never "Logo" or "Print" (bake.py's LEFT_OUT treats those as decal sources).
"""
import json
import math
import os

import bmesh
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(bpy.data.filepath), "..", "..", ".."))
OUTLINE = os.path.join(ROOT, "assets-src", "blender", "workbench", "sign-outline.json")

# the slat wall (room-walls.py)
SLAT_FRONT = 0.325
X0, PITCH, SLAT_W = -0.72, 0.040, 0.027
# the sign
SIGN_H = 0.28                 # height of the mark
SIGN_X = 0.77                 # centred on the monitor and its light bar (both x 0.77)
SIGN_Z0 = 0.62                # foot of the mark: 6 cm above the light bar (top z 0.559)
PLATE_T = 0.004               # steel plate
EASE = 0.0006                 # rounded edge (powder coat over a deburred cut)
GAP = 0.022                   # plate back to slat fronts
FACET_T = 0.0008              # satin inlay
RIM_T = 0.003                 # white acrylic layer behind the plate
STUD_R, STUD_CLEAR = 0.006, 0.010   # stud radius; least distance from a stud's centre to the plate's edge
STUDS = 6
# the light bar's rear light
HALO_POS = (0.77, 0.1235, 0.5495)   # just behind the bar's tube (tube y 0.0645..0.1198, z 0.534..0.559)
HALO_AIM = (0.0, 0.20, 0.30)        # up the slats: the beam's centre meets them at about z 0.85
HALO_W = 7.0


def log(*a):
    print("SIGN|", *a, flush=True)


# ---------------------------------------------------------------- collection + clean
room = bpy.data.collections["Room"]
col = bpy.data.collections.get("Room_Sign")
if col:
    for o in list(col.all_objects):
        bpy.data.objects.remove(o, do_unlink=True)
else:
    col = bpy.data.collections.new("Room_Sign")
    room.children.link(col)
for coll in (bpy.data.meshes, bpy.data.curves):
    for d in [d for d in coll if d.users == 0]:
        coll.remove(d)
if bpy.data.materials.get("Sign_Brushed_Steel"):       # the first facet finish, replaced by satin black
    bpy.data.materials.remove(bpy.data.materials["Sign_Brushed_Steel"])


# ---------------------------------------------------------------- materials
def material(name, rgb, rough, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (500, 0)
    b = nt.nodes.new("ShaderNodeBsdfPrincipled"); b.location = (200, 0)
    nt.links.new(b.outputs[0], out.inputs[0])
    b.inputs["Base Color"].default_value = (*rgb, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    m.diffuse_color = (*rgb, 1.0)
    return m, nt.nodes, nt.links, b


def bump(N, L, b, vec, scale, strength, distance):
    n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = 8
    if vec is not None:
        L.new(vec, n.inputs["Vector"])
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = strength; bp.inputs["Distance"].default_value = distance
    L.new(n.outputs["Fac"], bp.inputs["Height"])
    L.new(bp.outputs["Normal"], b.inputs["Normal"])
    return n


# matte black powder coat: a fine orange-peel texture
M_BLACK, N, L, b = material("Sign_Black_Steel", (0.016, 0.016, 0.017), 0.62)
b.inputs["Specular IOR Level"].default_value = 0.45
bump(N, L, b, None, 2200, 0.06, 0.0002)
# satin black for the facets: the same black, smoother, so they show as a change of sheen
M_SATIN, N, L, b = material("Sign_Satin_Black", (0.010, 0.010, 0.011), 0.26)
b.inputs["Specular IOR Level"].default_value = 0.5
bump(N, L, b, None, 2600, 0.02, 0.0001)
# matte white acrylic for the rim
M_WHITE, N, L, b = material("Sign_White_Acrylic", (0.80, 0.80, 0.79), 0.38)
bump(N, L, b, None, 1800, 0.02, 0.0001)


# ---------------------------------------------------------------- geometry
with open(OUTLINE) as f:
    outline = json.load(f)


def flat_piece(name, rings, mat, depth, ease, y_mid):
    """Extrude 2D rings (units: the mark's height) into a solid `depth` thick, edges rounded by `ease`, standing in
    the plane y = y_mid, facing -y (the room)."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "2D"; cu.fill_mode = "BOTH"
    cu.extrude = depth / 2 - ease
    cu.bevel_depth = ease; cu.bevel_resolution = 2
    for ring in rings:
        sp = cu.splines.new("POLY")
        sp.points.add(len(ring) - 1)
        for p, (x, y) in zip(sp.points, ring):
            p.co = (x * SIGN_H, y * SIGN_H, 0.0, 1.0)
        sp.use_cyclic_u = True
    o = bpy.data.objects.new(name, cu)
    col.objects.link(o)
    o.location = (SIGN_X, y_mid, SIGN_Z0)
    o.rotation_euler = (math.pi / 2, 0.0, 0.0)          # local z -> world -y, local y -> world z
    cu.materials.append(mat)
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.object.convert(target="MESH")
    o = bpy.data.objects[name]
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.set_sharp_from_angle(angle=math.radians(35))
    return o


y_back = SLAT_FRONT - GAP
y_front = y_back - PLATE_T
plate = flat_piece("Sign_Plate", outline["plate"], M_BLACK, PLATE_T, EASE, y_back - PLATE_T / 2)
facets = flat_piece("Sign_Facets", outline["facets"], M_SATIN, FACET_T, 0.00025, y_front - FACET_T / 2 + 0.0001)
rim = flat_piece("Sign_Outline", outline["outline"], M_WHITE, RIM_T, 0.0005, y_back + RIM_T / 2 - 0.0001)
y_rim = y_back + RIM_T - 0.0001                     # the rim's back: the studs run from here to the slats


# ---------------------------------------------------------------- studs on the slat centres
def inside(px, py, rings):
    hit = False
    for ring in rings:
        n = len(ring)
        for i in range(n):
            (x1, y1), (x2, y2) = ring[i], ring[(i + 1) % n]
            if (y1 > py) != (y2 > py) and px < x1 + (py - y1) * (x2 - x1) / (y2 - y1):
                hit = not hit
    return hit


def edge_dist(px, py, rings):
    d = 1e9
    for ring in rings:
        n = len(ring)
        for i in range(n):
            (x1, y1), (x2, y2) = ring[i], ring[(i + 1) % n]
            dx, dy = x2 - x1, y2 - y1
            t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / max(dx * dx + dy * dy, 1e-12)))
            d = min(d, math.hypot(px - x1 - t * dx, py - y1 - t * dy))
    return d


rings = [[(x * SIGN_H, y * SIGN_H) for x, y in r] for r in outline["plate"]]
half_w = outline["width"] * SIGN_H / 2
cands = []
k0 = math.ceil((SIGN_X - half_w - (X0 + PITCH / 2)) / PITCH)
for k in range(k0, k0 + int(2 * half_w / PITCH) + 2):
    lx = X0 + PITCH / 2 + k * PITCH - SIGN_X        # slat centre, in the mark's local x
    for j in range(0, int(SIGN_H / 0.004)):
        ly = j * 0.004
        if inside(lx, ly, rings) and edge_dist(lx, ly, rings) >= STUD_CLEAR:
            cands.append((lx, ly))
# the mark is cut as separate pieces (outer rings; the rest are holes): each gets studs for its share of the area,
# two at least, spread out: its highest candidate, then always the one farthest from those chosen
def area(r):
    return abs(0.5 * sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))))


pieces = [r for i, r in enumerate(rings) if not any(inside(*r[0], [o]) for j, o in enumerate(rings) if j != i)]
total = sum(area(r) for r in pieces)
studs = []
for r in pieces:
    own = [c for c in cands if inside(*c, [r])]
    want = max(2, round(STUDS * area(r) / total))
    pick = [max(own, key=lambda c: c[1])]
    while len(pick) < min(want, len(own)):
        pick.append(max(own, key=lambda c: min(math.hypot(c[0] - s[0], c[1] - s[1]) for s in pick)))
    studs += pick
bm = bmesh.new()
for lx, ly in studs:
    g = bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=STUD_R, radius2=STUD_R, depth=SLAT_FRONT - y_rim + 0.0006)
    for v in g["verts"]:
        v.co = Vector((SIGN_X + lx + v.co.x, (SLAT_FRONT + y_rim) / 2 + v.co.z, SIGN_Z0 + ly + v.co.y))
bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 1.0],
                offset=0.0006, segments=2, affect="EDGES", clamp_overlap=True)
me = bpy.data.meshes.new("Sign_Standoffs")
bm.normal_update(); bm.to_mesh(me); bm.free()
me.materials.append(M_BLACK)
for p in me.polygons:
    p.use_smooth = True
me.set_sharp_from_angle(angle=math.radians(35))
col.objects.link(bpy.data.objects.new("Sign_Standoffs", me))

# ---------------------------------------------------------------- the light bar's rear light
halo = bpy.data.objects["BarLight_Wall"]
halo.location = HALO_POS
halo.rotation_euler = Vector(HALO_AIM).to_track_quat("-Z", "X").to_euler()
halo.data.energy = HALO_W
halo.data.color = bpy.data.objects["BarLight_Down"].data.color

pts = [plate.matrix_world @ Vector(c) for c in plate.bound_box]
log("plate x", round(min(p.x for p in pts), 4), round(max(p.x for p in pts), 4),
    "y", round(min(p.y for p in pts), 4), round(max(p.y for p in pts), 4),
    "z", round(min(p.z for p in pts), 4), round(max(p.z for p in pts), 4))
log("studs", [(round(SIGN_X + x, 3), round(SIGN_Z0 + y, 3)) for x, y in studs], "of", len(cands), "candidates")
for o in col.objects:
    log(o.name, "tris", sum(len(p.vertices) - 2 for p in o.data.polygons))
bpy.ops.wm.save_mainfile()
log("saved", bpy.data.filepath)
