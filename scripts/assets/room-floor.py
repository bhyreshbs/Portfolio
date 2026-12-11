"""Room upgrade (2026-12): smoked-oak herringbone floor and a wool rug under the desk, built into workbench.blend.

  py -I scripts/assets/floor-textures.py            (draws the images, once)
  blender.exe -b assets-src/blender/workbench/workbench.blend --python scripts/assets/room-floor.py

Idempotent: rebuilds the Room_Floor material on the existing Floor object, and empties and rebuilds its own
collection Room_Rug (a child of Room, so the intro's link of Room picks it up), then saves (headless runs only).

Floor: the herringbone image covers the whole floor once (no repeat), mapped from world x/y, so it lines up
with the desk: one arrow line runs on the desk's centre toward the slat wall. Oiled finish: matte sheen,
roughness from the image (rougher in the joints and open pores), micro-bevels as bump.

Rug: 2.3 x 1.6 m, 5.5 mm hand-tufted wool with a rounded bound edge. It sits under the desk (whose glides
press into the pile) and runs forward to where a chair would roll, clear of the walls. Wool shading: very rough
with sheen, pile bump from the woven height map plus fine fibre noise."""
import bpy, bmesh, math, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEX = os.path.join(ROOT, "assets-src", "textures")

FX0, FX1, FY0, FY1 = -0.72, 4.0, -3.5, 0.346      # floor image extent (floor-textures.py)
FLOOR_Z = -0.75
RUG_W, RUG_D = 2.30, 1.60                          # rug image extent (floor-textures.py)
RUG_CX, RUG_Y1 = 0.725, 0.20                       # centred on the desk, back edge 0.125 m off the slats
RUG_T, RUG_EDGE, RUG_CORNER = 0.0055, 0.0025, 0.012


def log(*a):
    print("FLOOR|", *a, flush=True)


room = bpy.data.collections["Room"]
OWNED = ["Room_Rug"]
cols = {}
for name in OWNED:
    c = bpy.data.collections.get(name)
    if c:
        for o in list(c.all_objects):
            bpy.data.objects.remove(o, do_unlink=True)
    else:
        c = bpy.data.collections.new(name)
        room.children.link(c)
    cols[name] = c
for d in [d for d in bpy.data.meshes if d.users == 0]:
    bpy.data.meshes.remove(d)


def image(rel, non_color=False):
    path = os.path.join(TEX, rel)
    im = bpy.data.images.load(path, check_existing=True)
    try:
        im.filepath = bpy.path.relpath(path)
    except ValueError:
        pass
    if non_color:
        im.colorspace_settings.name = "Non-Color"
    return im


def fresh(name):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (600, 0)
    b = nt.nodes.new("ShaderNodeBsdfPrincipled"); b.location = (300, 0)
    nt.links.new(b.outputs[0], out.inputs[0])
    return m, nt.nodes, nt.links, b


def tex(nodes, links, im, vec, y):
    t = nodes.new("ShaderNodeTexImage"); t.image = im; t.extension = "EXTEND"; t.location = (-300, y)
    links.new(vec, t.inputs["Vector"])
    return t


# ---------------------------------------------------------------- floor
def floor_material():
    m, N, L, b = fresh("Room_Floor")
    g = N.new("ShaderNodeNewGeometry"); g.location = (-1100, 0)
    sep = N.new("ShaderNodeSeparateXYZ"); sep.location = (-900, 0)
    L.new(g.outputs["Position"], sep.inputs[0])
    uv = N.new("ShaderNodeCombineXYZ"); uv.location = (-500, 0)
    for axis, lo, hi, inp in (("X", FX0, FX1, "X"), ("Y", FY0, FY1, "Y")):
        mr = N.new("ShaderNodeMapRange"); mr.clamp = False; mr.location = (-700, 80 if axis == "X" else -80)
        mr.inputs["From Min"].default_value = lo; mr.inputs["From Max"].default_value = hi
        L.new(sep.outputs[axis], mr.inputs["Value"]); L.new(mr.outputs["Result"], uv.inputs[inp])
    alb = tex(N, L, image("floor_herringbone/floor_herringbone_albedo.jpg"), uv.outputs[0], 250)
    rgh = tex(N, L, image("floor_herringbone/floor_herringbone_rough.jpg", True), uv.outputs[0], 0)
    hgt = tex(N, L, image("floor_herringbone/floor_herringbone_height.png", True), uv.outputs[0], -250)
    L.new(alb.outputs["Color"], b.inputs["Base Color"])
    L.new(rgh.outputs["Color"], b.inputs["Roughness"])
    bp = N.new("ShaderNodeBump"); bp.location = (0, -250)
    bp.inputs["Strength"].default_value = 0.45; bp.inputs["Distance"].default_value = 0.0008
    L.new(hgt.outputs["Color"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Specular IOR Level"].default_value = 0.45      # hardwax oil: a soft sheen, no lacquer gloss
    m.diffuse_color = (0.055, 0.035, 0.024, 1)
    floor = bpy.data.objects["Floor"]
    if floor.material_slots and floor.material_slots[0].material is not m:
        floor.material_slots[0].material = m
    log("floor material rebuilt")


# ---------------------------------------------------------------- rug
def rounded_rect(hw, hh, r, seg=6):
    pts = []
    for cx, cy, a0 in ((hw - r, hh - r, 0), (-hw + r, hh - r, 90), (-hw + r, -hh + r, 180), (hw - r, -hh + r, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def build_rug(col):
    """A slab whose outline is a rounded rectangle, with a quarter-round bound edge: rings from the top face,
    round the edge, down the side and under to the bottom face."""
    cx, cy = RUG_CX, RUG_Y1 - RUG_D / 2
    z0, z1 = FLOOR_Z + 0.0002, FLOOR_Z + RUG_T
    prof = []                                   # (inset, z) from the top face inwards edge to the bottom
    for i in range(6):
        t = math.radians(90 * i / 5)
        prof.append((RUG_EDGE * (1 - math.sin(t)), z1 - RUG_EDGE + RUG_EDGE * math.cos(t)))
    prof += [(0.0, z0), (0.004, z0)]
    bm = bmesh.new()
    rings = []
    for inset, z in prof:
        ring = [bm.verts.new((cx + x, cy + y, z))
                for x, y in rounded_rect(RUG_W / 2 - inset, RUG_D / 2 - inset, RUG_CORNER - inset)]
        rings.append(ring)
    n = len(rings[0])
    for ra, rb in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((ra[i], ra[(i + 1) % n], rb[(i + 1) % n], rb[i]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uvl = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for l in f.loops:
            x, y = l.vert.co.x - (cx - RUG_W / 2), l.vert.co.y - (cy - RUG_D / 2)
            l[uvl].uv = (x / RUG_W, y / RUG_D)
    me = bpy.data.meshes.new("Rug")
    bm.to_mesh(me); bm.free()
    for p in me.polygons:
        p.use_smooth = abs(p.normal.z) < 0.99    # the rounded edge shades smooth, top and bottom stay flat
    me.materials.append(rug_material())
    o = bpy.data.objects.new("Rug", me)
    col.objects.link(o)
    log("rug", o.name, "x %.3f..%.3f y %.3f..%.3f top z %.4f" % (cx - RUG_W / 2, cx + RUG_W / 2, cy - RUG_D / 2, cy + RUG_D / 2, z1))
    return o


def rug_material():
    m, N, L, b = fresh("Rug_Wool")
    uv = N.new("ShaderNodeUVMap"); uv.uv_map = "UVMap"; uv.location = (-600, 0)
    alb = tex(N, L, image("rug_wool/rug_wool_albedo.jpg"), uv.outputs["UV"], 250)
    hgt = tex(N, L, image("rug_wool/rug_wool_height.png", True), uv.outputs["UV"], -250)
    L.new(alb.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.93
    b.inputs["Specular IOR Level"].default_value = 0.25
    b.inputs["Sheen Weight"].default_value = 0.55
    b.inputs["Sheen Roughness"].default_value = 0.45
    b.inputs["Sheen Tint"].default_value = (0.75, 0.75, 0.72, 1)
    # pile: the woven height map plus fine fibre fuzz
    fz = N.new("ShaderNodeTexNoise"); fz.location = (-300, -500)
    fz.inputs["Scale"].default_value = 900.0; fz.inputs["Detail"].default_value = 4
    L.new(uv.outputs["UV"], fz.inputs["Vector"])
    mix = N.new("ShaderNodeMath"); mix.operation = "MULTIPLY_ADD"; mix.location = (-50, -400)
    L.new(fz.outputs["Fac"], mix.inputs[0]); mix.inputs[1].default_value = 0.35; L.new(hgt.outputs["Color"], mix.inputs[2])
    bp = N.new("ShaderNodeBump"); bp.location = (100, -300)
    bp.inputs["Strength"].default_value = 0.6; bp.inputs["Distance"].default_value = 0.0012
    L.new(mix.outputs[0], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    m.diffuse_color = (0.021, 0.021, 0.02, 1)
    return m


# ---------------------------------------------------------------- run
floor_material()
build_rug(cols["Room_Rug"])
if bpy.app.background:   # in a live Blender, leave saving to the user
    bpy.ops.wm.save_mainfile()
    log("saved", bpy.data.filepath)
