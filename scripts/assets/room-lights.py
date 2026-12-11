"""Room upgrade (2026-12): LED light bars on the slat wall, a blue halo behind the logo sign, and the room's lighting
balance, built into workbench.blend.

  blender.exe -b assets-src/blender/workbench/workbench.blend --python scripts/assets/room-lights.py

Run last, after room-walls.py, room-plaster.py, room-sign.py and room-floor.py (it re-balances lights those scripts make).
Idempotent: empties and rebuilds its own collection Room_LEDs (a child of Room, so the intro's link picks it up) and its
own lights in Lights_Dark (LED_Bar_<n>_Wall/_Side/_Room, Sign_Halo); every other value it sets is absolute. Saves when
run headless only.

  Light bars   Five slim surface-mounted wall lights on the slats, after the user's reference (2026-12-11): an opal
               polycarbonate body, 14 x 10 mm with 3 mm radii, glowing on the front and both sides, black aluminium
               end caps and two hidden black standoffs that hold it 10 mm off a slat's centre line. Staggered heights,
               placed by ray-casting from every site camera stop (wide and tall layouts): the two tallest stand either
               side of the monitor and frame the logo sign and come down to the desk, so the close stops see their
               lower ends (the polaroid stop beside the wall socket, the tablet stop in the tablet's reflection); the
               wall right of x 1.7 is never in shot, so no bar goes there.
               Each bar lights the slats behind it (a warm halo up the slat faces), grazes its neighbours from both
               sides (the slat edges catch the light, as in the reference) and spills a little light into the room.
  Logo halo    The sign is halo-lit: blue LEDs on the back of its acrylic rim wash the slats in the 19 mm gap, so the
               mark stands out as a dark silhouette in a blue ring of light. The monitor light bar's rear light
               (BarLight_Wall) becomes its RGB backlight in the same blue, a soft blue ambience up the wall behind it.
  Balance      The architectural LEDs were pure 2700 K blackbody colours, which read orange: they become warm white as
               a camera white-balanced for the room sees them. The cool fill from the open side of the room and the
               world are lifted and made bluer: warm accents against a cool night room, and less of the frame in
               near-black."""
import bpy, bmesh, math
from mathutils import Vector


def log(*a):
    print("LIGHTS|", *a, flush=True)


# the slat wall (room-walls.py)
SLAT_FRONT, X0, PITCH, SLAT_W = 0.325, -0.72, 0.040, 0.027
SLAT0 = X0 + (PITCH - SLAT_W) / 2              # left edge of the first slat


def slat_centre(i):
    return SLAT0 + i * PITCH + SLAT_W / 2


# bars: (slat index, z bottom, z top); slat centres run -0.70 + 0.04 i
BARS = [
    (7, -0.52, 0.30),    # x -0.42: low at the left, under the shelf and past the desk's end, down towards the floor
    (16, 0.44, 1.40),    # x -0.06: up from the shelf, between the art print and the speaker
    (27, 0.02, 1.48),    # x  0.38: between the shelf's end and the monitor, down to the desk, left of the sign
    (43, 0.03, 1.60),    # x  1.02: behind the monitor's right edge, just left of the wall socket, right of the sign
    (57, 0.10, 1.30),    # x  1.58: over the desk's right end, beside the laptop
]
BAR_W, BAR_D, BAR_R, CAP = 0.014, 0.010, 0.003, 0.008
STANDOFF = 0.010
BAR_BACK = SLAT_FRONT - STANDOFF                # the bar's back face (y)

WARM_WHITE = (1.0, 0.60, 0.33)                 # 2700-3000 K LEDs as a camera balanced for the room sees them
BAR_WARM = (1.0, 0.66, 0.40)                   # the bars, a touch whiter than the coves
HALO_BLUE = (0.035, 0.22, 1.0)                 # 465 nm-ish blue

# watts per metre of bar
W_WALL, W_SIDE, W_ROOM = 9.0, 3.0, 3.5

room = bpy.data.collections["Room"]
lights_dark = bpy.data.collections["Lights_Dark"]
col = bpy.data.collections.get("Room_LEDs")
if col:
    for o in list(col.all_objects):
        bpy.data.objects.remove(o, do_unlink=True)
else:
    col = bpy.data.collections.new("Room_LEDs")
    room.children.link(col)
for o in [o for o in bpy.data.objects if o.name.startswith("LED_Bar_") or o.name == "Sign_Halo"]:
    bpy.data.objects.remove(o, do_unlink=True)
for coll in (bpy.data.meshes, bpy.data.lights):
    for d in [d for d in coll if d.users == 0]:
        coll.remove(d)


# ---------------------------------------------------------------- materials
def material(name):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (300, 0)
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    return m, b


M_OPAL, b = material("LED_Bar_Opal")
b.inputs["Base Color"].default_value = (0.9, 0.88, 0.85, 1)
b.inputs["Roughness"].default_value = 0.35
b.inputs["Emission Color"].default_value = (*BAR_WARM, 1)
b.inputs["Emission Strength"].default_value = 9.0
# the bar's own glow is what it looks like; the lights below do the lighting (keeps the bake free of mesh-light noise)
for owner in (M_OPAL, getattr(M_OPAL, "cycles", None)):
    if owner is not None and hasattr(owner, "emission_sampling"):
        owner.emission_sampling = "NONE"
M_OPAL.diffuse_color = (1, 0.8, 0.6, 1)
M_CAP, b = material("LED_Bar_Black")
b.inputs["Base Color"].default_value = (0.018, 0.018, 0.019, 1)
b.inputs["Roughness"].default_value = 0.4
b.inputs["Metallic"].default_value = 0.6
M_CAP.diffuse_color = (0.02, 0.02, 0.02, 1)


# ---------------------------------------------------------------- geometry
def section(cx, seg=4):
    """Rounded-rectangle cross-section of the bar (x across, y depth), counter-clockwise seen from above."""
    pts = []
    hw, hd = BAR_W / 2, BAR_D / 2
    cy = BAR_BACK - hd
    for ox, oy, a0 in ((hw - BAR_R, hd - BAR_R, 0), (-hw + BAR_R, hd - BAR_R, 90),
                       (-hw + BAR_R, -hd + BAR_R, 180), (hw - BAR_R, -hd + BAR_R, 270)):
        for k in range(seg + 1):
            a = math.radians(a0 + 90 * k / seg)
            pts.append((cx + ox + BAR_R * math.cos(a), cy + oy + BAR_R * math.sin(a)))
    return pts


def prism(bm, sec, z0, z1, mat):
    a = [bm.verts.new((x, y, z0)) for x, y in sec]
    b = [bm.verts.new((x, y, z1)) for x, y in sec]
    n = len(sec)
    for i in range(n):
        f = bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])); f.material_index = mat; f.smooth = True
    for ring in (list(reversed(a)), b):
        f = bm.faces.new(ring); f.material_index = mat


def cylinder_y(bm, cx, cz, r, y0, y1, mat, seg=12):
    a = [bm.verts.new((cx + r * math.cos(2 * math.pi * k / seg), y0, cz + r * math.sin(2 * math.pi * k / seg))) for k in range(seg)]
    b = [bm.verts.new((v.co.x, y1, v.co.z)) for v in a]
    for i in range(seg):
        f = bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i])); f.material_index = mat; f.smooth = True


def area(name, loc, size, energy, rgb, aim, spread=math.radians(170)):
    ld = bpy.data.lights.new(name, "AREA"); ld.shape = "RECTANGLE"; ld.size, ld.size_y = size
    ld.energy = energy; ld.color = rgb; ld.spread = spread
    o = bpy.data.objects.new(name, ld); lights_dark.objects.link(o); o.location = loc
    o.rotation_euler = Vector(aim).to_track_quat("-Z", "Y").to_euler()   # local y (size_y) stays vertical
    return o


def build_bar(n, slat, z0, z1):
    cx = slat_centre(slat)
    bm = bmesh.new()
    sec = section(cx)
    prism(bm, sec, z0, z0 + CAP, 1)
    prism(bm, sec, z0 + CAP, z1 - CAP, 0)
    prism(bm, sec, z1 - CAP, z1, 1)
    for zs in (z0 + 0.12 * (z1 - z0), z1 - 0.12 * (z1 - z0)):
        cylinder_y(bm, cx, zs, 0.004, BAR_BACK - 0.0005, SLAT_FRONT + 0.0004, 1)
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv = (l.vert.co.x * 10 + l.vert.co.y * 10, l.vert.co.z)
    me = bpy.data.meshes.new(f"Wall_Light_Bar_{n}")
    bm.to_mesh(me); bm.free()
    me.materials.append(M_OPAL); me.materials.append(M_CAP)
    o = bpy.data.objects.new(f"Wall_Light_Bar_{n}", me); col.objects.link(o)
    L = z1 - z0 - 2 * CAP
    zc = (z0 + z1) / 2
    yc = BAR_BACK - BAR_D / 2
    area(f"LED_Bar_{n}_Wall", (cx, BAR_BACK + 0.0005, zc), (0.010, L), W_WALL * L, BAR_WARM, (0, 1, 0))
    area(f"LED_Bar_{n}_SideL", (cx - BAR_W / 2 - 0.0005, yc, zc), (0.008, L), W_SIDE * L, BAR_WARM, (-1, 0.15, 0))
    area(f"LED_Bar_{n}_SideR", (cx + BAR_W / 2 + 0.0005, yc, zc), (0.008, L), W_SIDE * L, BAR_WARM, (1, 0.15, 0))
    area(f"LED_Bar_{n}_Room", (cx, BAR_BACK - BAR_D - 0.0005, zc), (0.010, L), W_ROOM * L, BAR_WARM, (0, -1, 0))
    log("bar", n, "x %.3f z %.2f..%.2f" % (cx, z0, z1))
    return o


# ---------------------------------------------------------------- logo halo
def sign_halo():
    rim = bpy.data.objects["Sign_Outline"]
    pts = [rim.matrix_world @ Vector(c) for c in rim.bound_box]
    x0, x1 = min(p.x for p in pts), max(p.x for p in pts)
    z0, z1 = min(p.z for p in pts), max(p.z for p in pts)
    yb = max(p.y for p in pts)                       # the rim's back face
    inset = 0.025                                    # LEDs sit well inside the rim: no light shows past its edge directly
    o = area("Sign_Halo", ((x0 + x1) / 2, yb + 0.001, (z0 + z1) / 2),
             (x1 - x0 - 2 * inset, z1 - z0 - 2 * inset), 2.2, HALO_BLUE, (0, 1, 0), spread=math.radians(180))
    log("halo", tuple(round(v, 3) for v in o.location), "size", round(o.data.size, 3), round(o.data.size_y, 3))
    bar = bpy.data.objects["BarLight_Wall"]           # the monitor bar's rear RGB backlight
    bar.data.color = HALO_BLUE
    bar.data.energy = 5.0


# ---------------------------------------------------------------- balance
def balance():
    for n in ("LED_Cove", "LED_Wash", "LED_Shelf"):
        bpy.data.objects[n].data.color = WARM_WHITE
    bpy.data.objects["Picture_Light"].data.color = (1.0, 0.66, 0.42)
    fill = bpy.data.objects["Cool_Fill"].data
    fill.color = (0.62, 0.74, 1.0); fill.energy = 22.0; fill.size, fill.size_y = 2.4, 0.6
    spill = bpy.data.objects["Warm_Spill_Right"].data
    spill.color = (1.0, 0.68, 0.45); spill.energy = 12.0
    bg = next(n for n in bpy.context.scene.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.010, 0.014, 0.026, 1)


for i, (slat, z0, z1) in enumerate(BARS, 1):
    build_bar(i, slat, z0, z1)
sign_halo()
balance()
if bpy.app.background:   # in a live Blender, leave saving to the user
    bpy.ops.wm.save_mainfile()
    log("saved", bpy.data.filepath)
