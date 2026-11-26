"""Add two wall chargers (and their cables) to the wall socket in workbench.blend.

  blender.exe -b assets-src/blender/workbench/workbench.blend --python scripts/assets/chargers.py

Idempotent: deletes any earlier Charger_* objects and the 'Chargers' collection, then rebuilds and saves.
Coordinates are world metres: x along the desk, y toward the wall (+), z up. The wall socket's front face is
y = 0.316; its two outlets are centred at x = 1.118 and x = 1.190, z = 0.130.

  Charger A (left outlet): white 3-port wall charger, two USB-C + one USB-A, cable to the laptop's USB-C plug.
  Charger B (right outlet): small 1-port white cube, cable dropped behind the laptop to a loose plug on the desk.
No brand marks anywhere (project rule)."""
import bpy, bmesh, math
from mathutils import Vector

SOCKET_Y = 0.316
Z0 = 0.130
WALL_Y = 0.325

# ---------------------------------------------------------------- clean
for o in [o for o in bpy.data.objects if o.name.startswith("Charger_")]:
    bpy.data.objects.remove(o, do_unlink=True)
if "Chargers" in bpy.data.collections:
    bpy.data.collections.remove(bpy.data.collections["Chargers"])
for me in [m for m in bpy.data.meshes if m.name.startswith("Charger_") and m.users == 0]:
    bpy.data.meshes.remove(me)
for cu in [c for c in bpy.data.curves if c.name.startswith("Charger_") and c.users == 0]:
    bpy.data.curves.remove(cu)

col = bpy.data.collections.new("Chargers")
bpy.context.scene.collection.children.link(col)

# ---------------------------------------------------------------- materials
def mat(name, rgb, rough, metal=0.0, bump=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    return m

def lin(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)

M_WHITE = mat("Charger_White", lin("#E4E2DC"), 0.52)
M_PORT = mat("Charger_PortBlack", lin("#101112"), 0.65)
M_STEEL = mat("Charger_Steel", lin("#A9ACB0"), 0.30, 1.0)
M_BRASS = mat("Charger_Pins", lin("#B9B2A2"), 0.28, 1.0)
M_CABLE = mat("Cable_White", lin("#DAD8D2"), 0.72)
M_SEAM = mat("Charger_Seam", lin("#8D8B85"), 0.6)
M_INK = mat("Charger_Print", lin("#8A8883"), 0.6)

# ---------------------------------------------------------------- helpers
def link(o):
    col.objects.link(o); return o

def box(name, size, center, material, bevel=0.0, seg=4, rot=(0, 0, 0)):
    """size = (x, y, z) full extents; center in world; optional rounded edges."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me)); o.location = center; o.rotation_euler = rot
    o.data.materials.append(material)
    if bevel:
        m = o.modifiers.new("Bevel", "BEVEL"); m.width = bevel; m.segments = seg; m.limit_method = "NONE"
        m.harden_normals = True
    for p in me.polygons: p.use_smooth = True
    return o

def cylinder_y(name, radius, length, y_from, x, z, material, verts=32, bevel=0.0):
    """Cylinder along +y starting at y_from."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=radius, radius2=radius, depth=length)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.transform(__import__("mathutils").Matrix.Rotation(math.radians(90), 4, "X"))  # axis z -> y
    o = link(bpy.data.objects.new(name, me)); o.location = (x, y_from + length / 2, z)
    o.data.materials.append(material)
    for p in me.polygons: p.use_smooth = True
    if bevel:
        m = o.modifiers.new("Bevel", "BEVEL"); m.width = bevel; m.segments = 2; m.limit_method = "ANGLE"
    return o

def rrect(w, h, r, n=6):
    pts = []
    for cx, cz, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n); pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return pts

def ring(name, w, h, r, thick_xy, depth, y_center, x, z, material):
    """Thin rounded-rectangle ring (seam line) around a body, axis along y."""
    outer = rrect(w + thick_xy * 2, h + thick_xy * 2, r + thick_xy); inner = rrect(w - thick_xy * 0.2, h - thick_xy * 0.2, max(r - thick_xy * 0.2, 0.0005))
    bm = bmesh.new(); n = len(outer)
    vo0 = [bm.verts.new((px, -depth / 2, pz)) for px, pz in outer]; vo1 = [bm.verts.new((px, depth / 2, pz)) for px, pz in outer]
    vi0 = [bm.verts.new((px, -depth / 2, pz)) for px, pz in inner]; vi1 = [bm.verts.new((px, depth / 2, pz)) for px, pz in inner]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((vo0[i], vo0[j], vo1[j], vo1[i]))      # outer wall
        bm.faces.new((vi1[i], vi1[j], vi0[j], vi0[i]))      # inner wall
        bm.faces.new((vo0[j], vo0[i], vi0[i], vi0[j]))      # front rim
        bm.faces.new((vo1[i], vo1[j], vi1[j], vi1[i]))      # back rim
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me)); o.location = (x, y_center, z); o.data.materials.append(material)
    for p in me.polygons: p.use_smooth = True
    return o

def cutter(name, size, center, bevel):
    o = box(name, size, center, M_PORT, bevel=bevel, seg=4)
    o.hide_render = True; o.display_type = "WIRE"
    return o

def boolean(body, cutters):
    for c in cutters:
        m = body.modifiers.new("Cut_" + c.name, "BOOLEAN"); m.object = c; m.operation = "DIFFERENCE"; m.solver = "EXACT"

def usbc_plug(name, x, z, y_face):
    """A USB-C plug inserted in a port on a front face at y_face, sticking out toward the room (-y).
    Returns (overmold, relief, y where the cable leaves the strain relief)."""
    L_over, L_rel = 0.020, 0.011
    over = box(name + "_Overmold", (0.0125, L_over, 0.0072), (x, y_face - L_over / 2, z), M_WHITE, bevel=0.0016, seg=3)
    rel = cylinder_y(name + "_Relief", 0.0033, L_rel, 0, x, z, M_WHITE, verts=24)
    rel.location.y = y_face - L_over - L_rel / 2 + 0.001
    return over, rel, y_face - L_over - L_rel + 0.001

# ---------------------------------------------------------------- charger bodies
def build_charger(tag, cx, w, h, depth, ports, legend=None):
    """Wall charger on the outlet at x = cx. Back face on the socket plate, front face toward the room."""
    y_back = SOCKET_Y; y_front = SOCKET_Y - depth
    body = box(f"Charger_{tag}_Body", (w, depth, h), (cx, (y_back + y_front) / 2, Z0), M_WHITE, bevel=min(w, h) * 0.11, seg=6)
    cuts = []
    for i, (kind, px) in enumerate(ports):
        sz = (0.0090, 0.012, 0.0030) if kind == "C" else (0.0138, 0.012, 0.0058)
        c = cutter(f"Charger_{tag}_PortCutter_{i}", sz, (cx + px, y_front + 0.004, Z0), 0.0014 if kind == "C" else 0.0006)
        cuts.append(c)
        # dark interior floor + tongue, so the slot reads as a port
        floor = box(f"Charger_{tag}_PortFloor_{i}", (sz[0] - 0.0004, 0.0004, sz[2] - 0.0004), (cx + px, y_front + 0.0099, Z0), M_PORT)
        tongue_sz = (0.0068, 0.0050, 0.0007) if kind == "C" else (0.0110, 0.0056, 0.0011)
        box(f"Charger_{tag}_PortTongue_{i}", tongue_sz, (cx + px, y_front + 0.0071, Z0), M_STEEL if kind == "C" else M_STEEL)
    boolean(body, cuts)
    # parting seam around the shell, a third of the way back
    ring(f"Charger_{tag}_Seam", w, h, min(w, h) * 0.11, 0.00035, 0.0006, y_front + depth * 0.62, cx, Z0, M_SEAM)
    # plug base boss + two 4 mm round pins (19 mm apart) going into the outlet
    cylinder_y(f"Charger_{tag}_Boss", 0.0125, 0.0048, SOCKET_Y, cx, Z0, M_WHITE, verts=48, bevel=0.0004)
    for k, dx in enumerate((-0.0095, 0.0095)):
        cylinder_y(f"Charger_{tag}_Pin_{k}", 0.0020, 0.0095, SOCKET_Y + 0.0006, cx + dx, Z0, M_BRASS, verts=20, bevel=0.0003)
    if legend:
        import bpy as _b
        cu = _b.data.curves.new(f"Charger_{tag}_Legend", "FONT"); cu.body = legend; cu.size = 0.0042; cu.align_x = "CENTER"; cu.align_y = "CENTER"
        t = link(_b.data.objects.new(f"Charger_{tag}_Legend", cu))
        t.rotation_euler = (math.radians(90), 0, 0)  # faces -y
        t.location = (cx - w * 0.28, y_front - 0.00005, Z0 + h * 0.30)
        t.data.materials.append(M_INK)
        t.data.extrude = 0.00005
    return body, y_front

A_X, B_X = 1.118, 1.190
A_body, A_front = build_charger("A", A_X, 0.052, 0.052, 0.027, [("C", -0.0145), ("C", 0.0), ("A", 0.0155)], legend="65W")
B_body, B_front = build_charger("B", B_X, 0.034, 0.034, 0.024, [("C", 0.0)])

# ---------------------------------------------------------------- plugs at the chargers' ports
plugA_over, plugA_rel, plugA_end = usbc_plug("Charger_A_Plug", A_X - 0.0145, Z0, A_front + 0.0006)
plugB_over, plugB_rel, plugB_end = usbc_plug("Charger_B_Plug", B_X, Z0, B_front + 0.0006)

# ---------------------------------------------------------------- cables
def cable(name, pts, radius, material):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.resolution_u = 14
    cu.bevel_depth = radius; cu.bevel_resolution = 3; cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER"); sp.bezier_points.add(len(pts) - 1)
    for p, co in zip(sp.bezier_points, pts):
        p.co = Vector(co); p.handle_left_type = p.handle_right_type = "AUTO"; p.radius = 1.0
    o = link(bpy.data.objects.new(name, cu)); cu.materials.append(material)
    return o

R = 0.0021
# laptop <-> charger A: out of the laptop's port toward the wall, down to the desk, a lazy loop, back up to A's plug
cable_ab = [
    (1.1660, 0.2095, Z0 - 0.0005), (1.1660, 0.2260, Z0 - 0.0020), (1.1700, 0.2480, 0.082), (1.1680, 0.2640, 0.020),
    (1.1450, 0.2760, R + 0.0003), (1.1050, 0.2830, R), (1.0650, 0.2700, R), (1.0480, 0.2380, R),
    (1.0700, 0.2100, R), (1.0950, 0.2200, 0.006), (1.1020, 0.2350, 0.060), (A_X - 0.0145, plugA_end - 0.004, Z0 - 0.010),
    (A_X - 0.0145, plugA_end + 0.0008, Z0),
]
cableA = cable("Charger_A_Cable", cable_ab, R, M_CABLE)

# charger B: drops behind the laptop, runs along the desk's back edge to a loose plug on the desk
bx = B_X
cable_b = [
    (bx, plugB_end + 0.0008, Z0), (bx, plugB_end - 0.005, Z0 - 0.012), (bx + 0.004, 0.2860, 0.060), (bx + 0.012, 0.2880, 0.014),
    (bx + 0.045, 0.2840, R), (bx + 0.140, 0.2700, R), (bx + 0.235, 0.2640, R), (bx + 0.300, 0.2430, R),
    (bx + 0.335, 0.2260, R),
]
cableB = cable("Charger_B_Cable", cable_b, R, M_CABLE)
# loose plug lying on the desk where the cable ends, continuing the cable's direction of travel
from mathutils import Euler
end = Vector(cable_b[-1]); prev = Vector(cable_b[-2])
d = (end - prev); d.z = 0; d.normalize()               # travel direction = the plug's tip direction
yaw = math.atan2(d.x, -d.y)                              # local +y (toward the cable) = -d
PZ = 0.0036
def lay(o, dy):
    """Place o dy metres along the plug's local y (negative = toward the tip) from the cable end."""
    o.location = (end.x - math.sin(yaw) * dy, end.y + math.cos(yaw) * dy, PZ if o.type == "MESH" and o.name.endswith(("Overmold", "Shell", "Tip", "Relief")) else o.location.z)
    o.rotation_euler = (0, 0, yaw)
    return o
lp_rel = lay(cylinder_y("Charger_B_LoosePlug_Relief", 0.0033, 0.011, 0, 0, 0, M_WHITE, verts=24), -0.0045)
lp_over = lay(box("Charger_B_LoosePlug_Overmold", (0.0125, 0.0200, 0.0072), (0, 0, 0), M_WHITE, bevel=0.0016, seg=3), -0.0200)
lp_shell = lay(box("Charger_B_LoosePlug_Shell", (0.0082, 0.0067, 0.0024), (0, 0, 0), M_STEEL, bevel=0.00115, seg=3), -0.0334)
lp_tip = lay(box("Charger_B_LoosePlug_Tip", (0.0074, 0.0004, 0.0016), (0, 0, 0), M_PORT, bevel=0.0006, seg=2), -0.0368)
cableB.data.splines[0].bezier_points[-1].co = Vector((end.x, end.y, PZ - 0.0003))  # cable ends inside the relief

# ---------------------------------------------------------------- re-route the laptop's old cable: it now runs to charger A
old = bpy.data.objects.get("Lap_Cable")
if old:
    bpy.data.objects.remove(old, do_unlink=True)
    for cu in [c for c in bpy.data.curves if c.name == "Lap_Cable" and c.users == 0]:
        bpy.data.curves.remove(cu)

for t in [o for o in bpy.data.objects if o.type == "FONT" and o.name.startswith("Charger_")]:
    bpy.ops.object.select_all(action="DESELECT"); t.select_set(True); bpy.context.view_layer.objects.active = t
    bpy.ops.object.convert(target="MESH")
bpy.ops.wm.save_mainfile()
print("CHG| saved; objects:", len([o for o in bpy.data.objects if o.name.startswith("Charger_")]))
