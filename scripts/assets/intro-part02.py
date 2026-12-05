"""Intro part 02: the wood-grain steel security door from the hallway into the room (intro-plan.html, step 02).

Run headless after intro-part01.py:
  blender.exe -b assets-src/blender/intro/intro.blend --python scripts/assets/intro-part02.py

Every run empties the Door collection and rebuilds it. Part 01's helpers are imported from intro-part01.py.

What is built (Blender coordinates, z up; the hallway is -y of the wall, the room +y):
  - reveal lining (3 mm steel, full 350 mm reveal) ending in a moulded 65 mm architrave on the hallway face, and a
    pressed-steel door frame (50 x 120 mm, 36 mm rebate, 50 mm flange on the room face), EPDM gasket in the stop
  - a 60 mm steel leaf with a printed walnut wood-grain finish under a satin lacquer (oak_veneer_01, darkened), two
    pressed panels per face (raised beads), on three weld-on barrel hinges (lift-off halves, grease nipples); the
    frame and architrave carry the same finish, grain turning horizontal on the head. The leaf's origin is on the
    hinge axis, so rotation_euler.z is the door angle
  - hallway side: spun-stainless rotary lock (fluted knob, indicator inlay, two marks on the rose) above a round
    return lever. Room side: matching lever, thumbturn, overhead closer
  - lock edge: forend with a bevelled latch and a deadbolt that really move; strike plate and dust boxes in the frame
  - polished black granite threshold; the leaf stops 10 mm above it, so the lit room shows as a line under the door

Door_Ctrl (empty) drives everything; custom props, 0..1:
  open       leaf angle 0..95 degrees (closer arms follow through drivers)
  lock_turn  rotary knob and thumbturn a quarter turn clockwise (seen from the passage); deadbolt retracts 19.5 mm
  handle     both levers press down 38 degrees; latch retracts 12.5 mm
  room_glow  warm spill on the room floor behind the door (default 1): the line of light under the closed door
Part 07 keys these from the hand; the interactive segments scrub them.
"""
import importlib.util
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

_spec = importlib.util.spec_from_file_location('intro_part01',
                                               os.path.join(os.path.dirname(__file__), 'intro-part01.py'))
p1 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(p1)
N, O, M, VM, MR, MIX, NOISE = p1.N, p1.O, p1.M, p1.VM, p1.MR, p1.MIX, p1.NOISE
sock, feed, new_mat, principled, image = p1.sock, p1.feed, p1.new_mat, p1.principled, p1.image
obj_from_bm, bm_box, bm_cyl, box_obj, apply_bool = p1.obj_from_bm, p1.bm_box, p1.bm_cyl, p1.box_obj, p1.apply_bool
tube, fillet, bevel_mod, uv_world, drive = p1.tube, p1.fillet, p1.bevel_mod, p1.uv_world, p1.drive
FLOOR, DOOR, ROOM, PY0 = p1.FLOOR, p1.DOOR, p1.ROOM, p1.PY0

# ---- layout (metres) ---------------------------------------------------------------------------------------------
X0, X1 = DOOR['x'] - DOOR['w'] / 2, DOOR['x'] + DOOR['w'] / 2      # structural opening 0.17 .. 1.27
Z1 = FLOOR + DOOR['h']                                             # opening head 1.40
YP, YR = PY0, ROOM['y0']                                           # passage face -3.85, room face -3.50
ARCH = p1.DOOR_ARCH                                                # frame flange on the room face
ARCH_P = p1.DOOR_ARCH_P                                            # architrave on the hallway face
LINER_T = 0.003                                                    # reveal lining
WOOD = os.path.join(p1.ROOT, 'assets-src', 'textures', 'oak_veneer_01')
# pressed panels, lower short and upper tall: side margin (clear of the lock stile), top/bottom margin, and the
# mid rail between them (from the leaf bottom)
PANEL_SIDE, PANEL_END, PANEL_RAIL = 0.16, 0.14, (0.62, 0.80)
BEAD = [(0.0, -0.0005), (0.0, 0.0010), (0.0030, 0.0034), (0.0080, 0.0042), (0.0140, 0.0036), (0.0190, 0.0016),
        (0.0220, 0.0), (0.0220, -0.0005)]                          # (inward, proud) section, 22 x 4 mm
YF = YR - 0.120                                                    # back of the frame profile
STOP_U, REB_U = 0.050, 0.036                                       # frame face width, rebate depth (inward from wall)
STOP_Y = YR - 0.066                                                # stop face (the gasket sits on it)
LY0 = STOP_Y + 0.004                                               # leaf passage face (gasket squeezed 4 mm)
LT = 0.060                                                         # leaf thickness
LY1 = LY0 + LT                                                     # leaf room face -3.502
LX0, LX1 = X0 + REB_U + 0.003, X1 - REB_U - 0.004                  # 3 mm gap at the hinges, 4 mm at the lock edge
THRESH_T = 0.010                                                   # granite proud of the floor
LZ0 = FLOOR + THRESH_T + 0.010                                     # 10 mm under the leaf: the light line
LZ1 = Z1 - REB_U - 0.003
HINGE = Vector((LX0 - 0.0015, YR + 0.015, FLOOR))                  # barrel axis, on the room side
OPEN_MAX = math.radians(95.0)
BACKSET = 0.070
SX = LX1 - BACKSET                                                 # lock and lever spindles
LOCK_Z, HANDLE_Z = FLOOR + 1.25, FLOOR + 1.02
YC = (LY0 + LY1) / 2                                               # latch and bolt run mid-leaf
LATCH_THROW, BOLT_THROW = 0.0125, 0.0195
LEVER_DOWN = math.radians(38.0)
# overhead closer (regular arm on the room side): pinion on the leaf, shoe on the frame head
CLOSER_P = Vector((HINGE.x + 0.10, LY1 + 0.024))                   # pinion axis (world, door closed)
CLOSER_S = Vector((0.51, YR + 0.016))                              # shoe pivot
ARM_L1, ARM_L2 = 0.24, 0.21
ZA, ZF = LZ1 + 0.013, LZ1 + 0.031                                  # main arm and forearm heights (above the leaf top)


def log(*a):
    print('[intro-part02]', *a, flush=True)


# ---- geometry helpers --------------------------------------------------------------------------------------------
def lathe(bm, prof, s=1, seg=64, mat=0, flutes=0, fdepth=0.0, caps=True):
    """Solid of revolution about local y. prof: (t, r[, flute weight]) with t along s*y. Flutes are narrow grooves."""
    rings = []
    for row in prof:
        t, r = row[0], row[1]
        fw = row[2] if len(row) > 2 else 0.0
        if r < 1e-7:                                   # closes on the axis: a single pole vertex
            rings.append([bm.verts.new((0.0, s * t, 0.0))])
            continue
        ring = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            rr = r - (fdepth * fw * (0.5 + 0.5 * math.cos(flutes * a)) ** 4 if flutes and fw else 0.0)
            ring.append(bm.verts.new((rr * math.cos(a), s * t, rr * math.sin(a))))
        rings.append(ring)
    faces = []
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        for i in range(seg):
            j = (i + 1) % seg
            if len(b) == 1:
                faces.append(bm.faces.new((a[i], a[j], b[0])))
            elif len(a) == 1:
                faces.append(bm.faces.new((a[0], b[j], b[i])))
            else:
                faces.append(bm.faces.new((a[i], a[j], b[j], b[i])))
    if caps:
        for ring in (rings[0], rings[-1]):
            if len(ring) > 2:
                faces.append(bm.faces.new(ring))
    for f in faces:
        f.material_index = mat
    return faces


def prism(bm, poly, z0, z1, mat=0):
    """Polygon (x, y) extruded along z."""
    lo = [bm.verts.new((x, y, z0)) for x, y in poly]
    hi = [bm.verts.new((x, y, z1)) for x, y in poly]
    n = len(poly)
    fs = [bm.faces.new(lo), bm.faces.new(hi)]
    fs += [bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i])) for i in range(n)]
    for f in fs:
        f.material_index = mat


def screw(bm, c, axis, r=0.0035, head=0, socket=1):
    """Flush countersunk screw: low chamfered head with a hex socket (axis points out of the surface)."""
    c, ax = Vector(c), Vector(axis).normalized()
    bm_cyl(bm, c - ax * 0.0006, c + ax * 0.0006, r, 20, head, r * 0.88)
    bm_cyl(bm, c + ax * 0.0005, c + ax * 0.00075, r * 0.42, 6, socket)


def sweep(bm, prof, mat=0, z_lo=None):
    """Sweep a (u, y) profile around the opening (left jamb, head, right jamb) with mitred head corners.
    u is measured inward from the structural opening's faces."""
    z_lo = FLOOR if z_lo is None else z_lo

    def at(u, y, k):
        return [(X0 + u, y, z_lo), (X0 + u, y, Z1 - u), (X1 - u, y, Z1 - u), (X1 - u, y, z_lo)][k]

    rings = [[bm.verts.new(at(u, y, k)) for u, y in prof] for k in range(4)]
    n = len(prof)
    fs = []
    for k in range(3):
        for j in range(n):
            fs.append(bm.faces.new((rings[k][j], rings[k][(j + 1) % n], rings[k + 1][(j + 1) % n],
                                    rings[k + 1][j])))
    fs += [bm.faces.new(rings[0]), bm.faces.new(rings[3])]
    for f in fs:
        f.material_index = mat


def finish(ob, smooth_deg=None):
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    if smooth_deg is not None:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(smooth_deg))
    return ob


def mesh_obj(name, col, build, mats, origin=(0, 0, 0), smooth_deg=None):
    """build(bm) fills a bmesh in coordinates local to origin; the object is placed at origin."""
    bm = bmesh.new()
    build(bm)
    ob = obj_from_bm(name, col, bm, mats, Matrix.Translation(origin))
    return finish(ob, smooth_deg)


def parent_keep(child, parent):
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()


def curve_bm(cu_ob):
    """Mesh of an evaluated curve object, as a bmesh; the curve object is deleted."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(cu_ob.evaluated_get(dg))
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    cu = cu_ob.data
    bpy.data.objects.remove(cu_ob, do_unlink=True)
    bpy.data.curves.remove(cu)
    return bm


# ---- materials ---------------------------------------------------------------------------------------------------
def mat_woodgrain(name, smudges=False, head_swap=False):
    """Wood-grain steel: a printed walnut grain (oak_veneer_01 darkened and warmed) under a satin lacquer coat.
    The grain runs vertically (box projection on Object coordinates, stretched along z so it reads as long grain);
    with head_swap it turns horizontal on the frame head (mitre at 45 degrees). smudges: hand marks round the
    lock and lever, scuffs low down (the leaf, whose origin is the hinge axis at floor level)."""
    m, nt, out = new_mat(name)
    co = O(N(nt, 'ShaderNodeTexCoord'), 'Object')
    sep = N(nt, 'ShaderNodeSeparateXYZ', {'Vector': co})
    X, Y, Z = O(sep, 'X'), O(sep, 'Y'), O(sep, 'Z')
    vec = co
    if head_swap:
        head = M(nt, 'LESS_THAN', M(nt, 'SUBTRACT', Z1, Z),
                 M(nt, 'MINIMUM', M(nt, 'SUBTRACT', X, X0), M(nt, 'SUBTRACT', X1, X)))
        swapped = VM(nt, 'MULTIPLY', O(N(nt, 'ShaderNodeCombineXYZ', {'X': M(nt, 'ADD', Z, Y), 'Y': X, 'Z': X}),
                                       'Vector'), (1.0, 0.667, 1.0))
        mv = N(nt, 'ShaderNodeMix', data_type='VECTOR')
        feed(nt, sock(mv, 'Factor', 'VALUE'), head)
        feed(nt, sock(mv, 'A', 'VECTOR'), co)
        feed(nt, sock(mv, 'B', 'VECTOR'), swapped)
        vec = O(mv, 'Result', 'VECTOR')
    uvw = VM(nt, 'MULTIPLY', vec, (0.9, 0.9, 0.6))

    def tex(f, nc):
        return O(N(nt, 'ShaderNodeTexImage', {'Vector': uvw}, image=image(os.path.join(WOOD, f), nc),
                   projection='BOX', projection_blend=0.15), 'Color')
    diff = tex('oak_veneer_01_diff_2k.jpg', False)
    rough = tex('oak_veneer_01_rough_2k.jpg', True)
    walnut = O(N(nt, 'ShaderNodeHueSaturation', {'Color': diff, 'Hue': 0.50, 'Saturation': 0.64, 'Value': 0.30}),
               'Color')
    col = O(N(nt, 'ShaderNodeBrightContrast', {'Color': walnut, 'Contrast': 0.10}), 'Color')
    col = MIX(nt, 0.20, col, (0.42, 0.33, 0.27, 1), 'MULTIPLY')
    r = MR(nt, rough, 0.3, 0.9, 0.34, 0.52, False)
    peel = NOISE(nt, co, 900.0, 2.0, 0.5)
    if smudges:
        near = None
        for px, pz, rad, w in ((SX - HINGE.x - 0.05, HANDLE_Z - FLOOR, 0.13, 1.0),
                               (SX - HINGE.x, LOCK_Z - FLOOR, 0.08, 0.8), (SX - HINGE.x - 0.10, 1.30, 0.16, 0.45)):
            dx, dz = M(nt, 'SUBTRACT', X, px), M(nt, 'SUBTRACT', Z, pz)
            d = M(nt, 'SQRT', M(nt, 'ADD', M(nt, 'MULTIPLY', dx, dx), M(nt, 'MULTIPLY', dz, dz)))
            f = MR(nt, d, rad, rad * 0.25, 0.0, w)
            near = f if near is None else M(nt, 'MAXIMUM', near, f)
        smudge = M(nt, 'MULTIPLY', near, MR(nt, NOISE(nt, VM(nt, 'MULTIPLY', co, (1.0, 1.0, 2.4)), 40.0, 6.0, 0.7),
                                           0.50, 0.72))
        scuff = M(nt, 'MULTIPLY', MR(nt, Z, 0.42, 0.04),
                  MR(nt, NOISE(nt, VM(nt, 'MULTIPLY', co, (1.0, 1.0, 10.0)), 34.0, 8.0, 0.75), 0.63, 0.71))
        col = MIX(nt, M(nt, 'MULTIPLY', scuff, 0.35), col, (0.09, 0.07, 0.055, 1))
        coat_r = M(nt, 'ADD', M(nt, 'SUBTRACT', 0.30, M(nt, 'MULTIPLY', smudge, 0.12)),
                   M(nt, 'MULTIPLY', scuff, 0.25))
    else:
        coat_r = 0.30
    b = principled(nt, out, Base_Color=col, Roughness=r, Coat_Weight=0.45, Coat_Roughness=coat_r, Coat_IOR=1.5)
    pores = N(nt, 'ShaderNodeBump', {'Height': M(nt, 'MULTIPLY', O(N(nt, 'ShaderNodeRGBToBW', {'Color': diff}), 'Val'),
                                              -1.0), 'Distance': 0.00025, 'Strength': 0.35})
    nt.links.new(O(pores, 'Normal'), sock(b, 'Normal'))
    nt.links.new(O(N(nt, 'ShaderNodeBump', {'Height': peel, 'Distance': 0.0001, 'Strength': 0.35}), 'Normal'),
                 sock(b, 'Coat Normal'))
    return m


def mat_spun(name, shade=0.64, rough=0.20):
    """Spun (concentric-brushed) stainless for roses and the knob: anisotropic round the spindle (local y)."""
    m, nt, out = new_mat(name)
    co = O(N(nt, 'ShaderNodeTexCoord'), 'Object')
    sep = N(nt, 'ShaderNodeSeparateXYZ', {'Vector': co})
    rad = M(nt, 'SQRT', M(nt, 'ADD', M(nt, 'MULTIPLY', O(sep, 'X'), O(sep, 'X')),
                           M(nt, 'MULTIPLY', O(sep, 'Z'), O(sep, 'Z'))))
    rings = NOISE(nt, O(N(nt, 'ShaderNodeCombineXYZ', {'X': rad}), 'Vector'), 2600.0, 2.0, 0.5)
    tan = O(N(nt, 'ShaderNodeTangent', direction_type='RADIAL', axis='Y'), 'Tangent')
    principled(nt, out, Base_Color=(shade, shade, shade * 0.985, 1), Metallic=1.0,
               Roughness=MR(nt, rings, 0.3, 0.7, rough - 0.06, rough + 0.08, False),
               Anisotropic=0.6, Tangent=tan)
    return m


def mat_brushed(name, shade=0.62, rough=0.26):
    """Straight-brushed stainless (grain along x via the UV map) for the forend, strike and levers."""
    m, nt, out = new_mat(name)
    tc = N(nt, 'ShaderNodeTexCoord')
    co = O(tc, 'Object')
    streak = NOISE(nt, VM(nt, 'MULTIPLY', O(tc, 'UV'), (3.0, 900.0, 0.0)), 1.0, 2.0, 0.5)   # grain along UV u
    fing = MR(nt, NOISE(nt, co, 18.0, 5.0, 0.6), 0.55, 0.72)
    tan = O(N(nt, 'ShaderNodeTangent', direction_type='UV_MAP', uv_map='UVMap'), 'Tangent')
    r = M(nt, 'ADD', MR(nt, streak, 0.3, 0.7, rough - 0.07, rough + 0.07, False), M(nt, 'MULTIPLY', fing, 0.10))
    principled(nt, out, Base_Color=(shade, shade, shade * 0.985, 1), Metallic=1.0, Roughness=r,
               Anisotropic=0.5, Tangent=tan)
    return m


def mat_granite(name):
    """Polished black granite (Absolute Black style): near-black ground, grey and a few white crystals, mirror polish
    that dulls slightly where feet cross it."""
    m, nt, out = new_mat(name)
    co = O(N(nt, 'ShaderNodeTexCoord'), 'Object')
    grain = O(N(nt, 'ShaderNodeSeparateColor', {'Color': O(N(nt, 'ShaderNodeTexVoronoi', {'Vector': co,
                                                                                         'Scale': 260.0}), 'Color')}),
              'Red')
    fine = O(N(nt, 'ShaderNodeSeparateColor', {'Color': O(N(nt, 'ShaderNodeTexVoronoi', {'Vector': co,
                                                                                        'Scale': 700.0}), 'Color')}),
             'Red')
    cloud = NOISE(nt, co, 25.0, 5.0, 0.6)
    col = MIX(nt, MR(nt, cloud, 0.35, 0.75, 0.0, 0.5), (0.008, 0.008, 0.009, 1), (0.020, 0.020, 0.021, 1))
    col = MIX(nt, MR(nt, grain, 0.88, 0.90), col, (0.034, 0.034, 0.036, 1))
    col = MIX(nt, MR(nt, fine, 0.988, 0.99), col, (0.20, 0.20, 0.19, 1))
    wear = MR(nt, NOISE(nt, VM(nt, 'MULTIPLY', co, (3.0, 1.0, 1.0)), 6.0, 5.0, 0.6), 0.45, 0.70)
    principled(nt, out, Base_Color=col, Roughness=M(nt, 'ADD', 0.05, M(nt, 'MULTIPLY', wear, 0.10)), IOR=1.55)
    return m


def build_materials():
    S = p1.mat_simple
    return {
        'leaf': mat_woodgrain('Door_Woodgrain_Leaf', smudges=True),
        'frame': mat_woodgrain('Door_Woodgrain_Frame', head_swap=True),
        'hinge': S('Hinge_Steel_Dark', (0.11, 0.11, 0.105), 0.32, 1.0, noise_rough=0.05, noise_scale=400),
        'spun': mat_spun('Steel_Spun_Stainless'),
        'brushed': mat_brushed('Steel_Brushed_Stainless'),
        'threshold': mat_granite('Threshold_Granite_Black'),
        'rubber': S('Rubber_EPDM', (0.014, 0.014, 0.014), 0.78, noise_rough=0.06, noise_scale=120),
        'dust': S('Dust_Box_Black', (0.008, 0.008, 0.008), 0.7),
        'inlay': S('Inlay_Black_Enamel', (0.006, 0.006, 0.007), 0.28),
        'satin': S('Closer_Satin_Black', (0.022, 0.022, 0.024), 0.34, coat=0.15, noise_rough=0.04,
                   noise_scale=300, bump=0.0001),
        'bright': S('Steel_Bright', (0.70, 0.70, 0.69), 0.22, 1.0, noise_rough=0.05, noise_scale=500),
    }


# ---- build -------------------------------------------------------------------------------------------------------
def clear_door():
    col = bpy.data.collections['Door']
    for o in list(col.all_objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for c in list(col.children):
        bpy.data.collections.remove(c)
    bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=False, do_recursive=True)
    return col


def build_frame(col, m):
    def lining(bm):
        sweep(bm, [(0.0, YF + 0.002), (LINER_T, YF + 0.002), (LINER_T, YP + 0.001), (0.0, YP + 0.001)])
    lin = mesh_obj('Door_Reveal_Lining', col, lining, [m['frame']])
    bevel_mod(lin, 0.0008, 1)

    # moulded architrave on the hallway face: 19 mm at the opening, stepping down to a 12 mm slope and a rounded
    # outer edge; it runs to the floor (the skirting butts into it)
    arch = [(LINER_T, 0.0), (LINER_T, 0.016), (LINER_T - 0.002, 0.0185), (LINER_T - 0.005, 0.019), (-0.014, 0.019),
            (-0.016, 0.0182), (-0.017, 0.0160), (-0.019, 0.0150), (-0.048, 0.0130), (-0.056, 0.0124),
            (-0.060, 0.0112), (-0.0615, 0.0092), (LINER_T - ARCH_P, 0.0065), (LINER_T - ARCH_P, 0.0)]

    def architrave(bm):
        sweep(bm, [(u, YP - d) for u, d in arch])
    ar = mesh_obj('Door_Architrave', col, architrave, [m['frame']], smooth_deg=32)
    bevel_mod(ar, 0.0006, 1)

    def frame(bm):
        sweep(bm, [(0.0, YF), (STOP_U, YF), (STOP_U, STOP_Y), (REB_U, STOP_Y), (REB_U, YR + 0.003),
                   (-ARCH, YR + 0.003), (-ARCH, YR), (0.0, YR)])
    fr = mesh_obj('Door_Frame', col, frame, [m['frame'], m['dust']])
    # strike side: latch and bolt pockets (dust boxes) behind the strike plate
    xs = X1 - REB_U
    pockets = [((xs - 0.004, YC - 0.011, HANDLE_Z - 0.019), (xs + 0.016, YC + 0.011, HANDLE_Z + 0.019)),
               ((xs - 0.004, YC - 0.010, LOCK_Z - 0.024), (xs + 0.026, YC + 0.010, LOCK_Z + 0.024))]
    cut = [box_obj(f'cut_pocket{i}', col, a, b, []) for i, (a, b) in enumerate(pockets)]
    for c in cut:
        col.objects.unlink(c)
    apply_bool(fr, cut)
    for p in fr.data.polygons:
        c = p.center
        p.material_index = 1 if (xs + 0.0005 < c.x < xs + 0.03 and any(a[1] - 1e-4 <= c.y <= b[1] + 1e-4 and
                                                          a[2] - 1e-4 <= c.z <= b[2] + 1e-4 for a, b in pockets)) else 0
    bevel_mod(fr, 0.0015, 2)

    # strike plate (flush, 0.5 mm proud of the rebate face) with the same two openings
    def strike(bm):
        bm_box(bm, (xs - 0.0005, YC - 0.024, HANDLE_Z - 0.060), (xs + 0.0015, YC + 0.024, LOCK_Z + 0.062))
    st = mesh_obj('Door_Strike_Plate', col, strike, [m['brushed'], m['inlay']])
    cut = [box_obj(f'cut_strike{i}', col, (a[0] - 0.01, a[1], a[2]), (xs + 0.01, b[1], b[2]), [])
           for i, (a, b) in enumerate(pockets)]
    for c in cut:
        col.objects.unlink(c)
    apply_bool(st, cut)
    uv_world(st, lambda p, co: (co.z, co.y))
    bevel_mod(st, 0.0006, 1)
    bm = bmesh.new()
    for z in (HANDLE_Z - 0.044, LOCK_Z + 0.046):
        screw(bm, (xs - 0.0005, YC, z), (-1, 0, 0), 0.003)
    obj_from_bm('Door_Strike_Screws', col, bm, [m['bright'], m['inlay']])

    # EPDM D-gasket in the stop, squeezed by the closed leaf
    u, y = REB_U + 0.008, STOP_Y + 0.002
    pts = [(X0 + u, y, LZ0 + 0.004), (X0 + u, y, Z1 - u), (X1 - u, y, Z1 - u), (X1 - u, y, LZ0 + 0.004)]
    g = tube('Door_Gasket', col, fillet(pts, 0.006, 4), 0.0035, m['rubber'], res=2)
    g.data.bevel_mode = 'ROUND'

    # polished black granite threshold between the architraves, set into the floor, rounded nosing on both sides
    def threshold(bm):
        bm_box(bm, (X0 + LINER_T, YP - 0.016, FLOOR - 0.010), (X1 - LINER_T, YR + 0.004, FLOOR + THRESH_T))
    th = mesh_obj('Door_Threshold', col, threshold, [m['threshold']])
    bevel_mod(th, 0.0045, 4)
    return fr


def build_leaf(col, m):
    def leaf(bm):
        bm_box(bm, (LX0 - HINGE.x, LY0 - HINGE.y, LZ0 - FLOOR), (LX1 - HINGE.x, LY1 - HINGE.y, LZ1 - FLOOR))
    lf = mesh_obj('Door_Leaf', col, leaf, [m['leaf']], origin=HINGE)
    bevel_mod(lf, 0.0018, 3)
    lf.rotation_mode = 'XYZ'

    # pressed panels: a 22 x 4 mm bead (mitred) round a short lower and a tall upper panel, on both faces
    x0, x1 = LX0 - HINGE.x + PANEL_SIDE, LX1 - HINGE.x - PANEL_SIDE
    zb, zt = LZ0 - FLOOR + PANEL_END, LZ1 - FLOOR - PANEL_END
    rects = [(x0, zb, x1, PANEL_RAIL[0]), (x0, PANEL_RAIL[1], x1, zt)]

    def beads(bm):
        for yf, s in ((LY0 - HINGE.y, -1), (LY1 - HINGE.y, 1)):
            for a0, b0, a1, b1 in rects:
                rings = [[bm.verts.new((cx + sx * t, yf + s * h, cz + sz * t)) for t, h in BEAD]
                         for cx, cz, sx, sz in ((a0, b0, 1, 1), (a0, b1, 1, -1), (a1, b1, -1, -1), (a1, b0, -1, 1))]
                n = len(BEAD)
                for k in range(4):
                    r0, r1 = rings[k], rings[(k + 1) % 4]
                    for j in range(n):
                        bm.faces.new((r0[j], r0[(j + 1) % n], r1[(j + 1) % n], r1[j]))
    bd = mesh_obj('Door_Panel_Beads', col, beads, [m['leaf']], origin=HINGE, smooth_deg=35)
    parent_keep(bd, lf)
    return lf


def build_hinges(col, m, leaf):
    """Three weld-on lift-off barrel hinges: the lower half is welded to the frame, the upper to the leaf."""
    r, hx, hy = 0.011, HINGE.x, HINGE.y
    fixed, moving = bmesh.new(), bmesh.new()
    span = (LZ1 - LZ0)
    for zc in (LZ0 + 0.24, LZ0 + span / 2 + 0.02, LZ1 - 0.24):
        for bm, sgn in ((fixed, -1), (moving, 1)):
            end = zc + sgn * 0.070
            bm_cyl(bm, (hx, hy, zc + sgn * 0.0012), (hx, hy, end - sgn * 0.003), r, 32, 0)
            bm_cyl(bm, (hx, hy, end - sgn * 0.003), (hx, hy, end), r, 32, 0, r * 0.78)
        bm_cyl(fixed, (hx, hy, zc - 0.0012), (hx, hy, zc + 0.0012), r * 0.93, 32, 1)          # thrust washer
        # weld tabs: frame half onto the frame's room face, leaf half onto the leaf's room face
        bm_box(fixed, (X0 - 0.002, YR + 0.003, zc - 0.066), (hx - 0.006, YR + 0.008, zc - 0.006), 0)
        bm_box(moving, (hx + 0.006, LY1, zc + 0.006), (hx + 0.036, LY1 + 0.008, zc + 0.066), 0)
        # grease nipple on the leaf half, facing the room
        bm_cyl(moving, (hx, hy + r - 0.001, zc + 0.045), (hx, hy + r + 0.004, zc + 0.045), 0.0035, 6, 1)
        bm_cyl(moving, (hx, hy + r + 0.004, zc + 0.045), (hx, hy + r + 0.0065, zc + 0.045), 0.0022, 12, 1)
        bmesh.ops.create_uvsphere(moving, u_segments=12, v_segments=8, radius=0.0024,
                                  matrix=Matrix.Translation((hx, hy + r + 0.0075, zc + 0.045)))
    for f in moving.faces:
        if f.material_index == 0 and len(f.verts) > 4 and all(abs(v.co.y - (hy + r + 0.0075)) < 0.003
                                                              for v in f.verts):
            f.material_index = 1
    a = finish(obj_from_bm('Door_Hinges_Frame', col, fixed, [m['hinge'], m['bright']]), 40)
    b = finish(obj_from_bm('Door_Hinges_Leaf', col, moving, [m['hinge'], m['bright']]), 40)
    for o in (a, b):
        bevel_mod(o, 0.0008, 1)
    parent_keep(b, leaf)


def rose_profile(r, h=0.009):
    return [(0.0, r), (h * 0.55, r), (h * 0.80, r - 0.0012), (h * 0.95, r - 0.0030), (h, r - 0.0058),
            (h, 0.0)]


def lever(col, m, s, origin, name):
    """Round return lever (19 mm bar) on its collar; origin on the spindle, outward = s*y."""
    t_out, reach, back = 0.064, 0.124, 0.036
    pts = fillet([(0, s * 0.004, 0), (0, s * t_out, 0), (-reach, s * t_out, 0), (-reach, s * back, 0)], 0.017, 10)
    cu = tube(name + '_tmp', col, pts, 0.0095, m['brushed'], res=4)
    bm = curve_bm(cu)
    for f in bm.faces:
        f.material_index = 0
    lathe(bm, [(0.006, 0.0138), (0.0165, 0.0138), (0.0185, 0.0128), (0.021, 0.0108)], s, 48, 0)
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=0.0095,
                              matrix=Matrix.Translation((-reach, s * back, 0)))
    bm_cyl(bm, (0, s * 0.012, -0.0133), (0, s * 0.012, -0.0141), 0.0019, 6, 1)    # grub screw under the collar
    ob = obj_from_bm(name, col, bm, [m['brushed'], m['inlay']], Matrix.Translation(origin))
    uv_world(ob, lambda p, co: (co.x + co.y * s, co.z))   # brushing runs along the bar
    finish(ob, 45)
    ob.rotation_mode = 'XYZ'
    return ob


def build_hardware(col, m, leaf, ctrl):
    """Passage side: rotary lock over a lever. Room side: lever and thumbturn. Lock edge: forend, latch, bolt."""
    moving = []
    for s, y in ((-1, LY0), (1, LY1)):
        side = 'Passage' if s < 0 else 'Room'
        hz = Vector((SX, y, HANDLE_Z))
        moving.append(mesh_obj(f'Door_Rose_Lever_{side}', col, lambda bm: lathe(bm, rose_profile(0.027), s, 64),
                               [m['spun']], hz, 30))
        lv = lever(col, m, s, hz, f'Door_Lever_{side}')
        fc = lv.driver_add('rotation_euler', 1)
        _driver(fc, ctrl, 'handle', f'{-LEVER_DOWN:.6f}*m')
        moving.append(lv)

    # rotary lock, passage side: 76 mm spun rose with two engraved marks, fluted knob with an indicator inlay
    lz = Vector((SX, LY0, LOCK_Z))

    def lock_rose(bm):
        lathe(bm, [(0.0, 0.038), (0.005, 0.038), (0.0072, 0.0368), (0.0085, 0.0345), (0.009, 0.032), (0.009, 0.0)],
              -1, 96, 0)
        for ang in (90.0, 0.0):                         # locked (up) and open (toward the lock edge, +x)
            a = math.radians(ang)
            c = Vector((math.cos(a), 0, math.sin(a)))
            side = Vector((-c.z, 0, c.x))
            p0, p1_ = c * 0.0292, c * 0.0316
            q = [p0 - side * 0.0006, p1_ - side * 0.0006, p1_ + side * 0.0006, p0 + side * 0.0006]
            lo = [bm.verts.new((v.x, -0.0089, v.z)) for v in q]
            hi = [bm.verts.new((v.x, -0.00905, v.z)) for v in q]
            for f in [bm.faces.new(lo), bm.faces.new(hi)] + [bm.faces.new((lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4],
                                                                         hi[i])) for i in range(4)]:
                f.material_index = 1
    moving.append(mesh_obj('Door_Lock_Rose', col, lock_rose, [m['spun'], m['inlay']], lz, 30))

    def knob(bm):
        lathe(bm, [(0.0085, 0.0130), (0.0150, 0.0130), (0.0172, 0.0200), (0.0188, 0.0270, 0.5),
                   (0.0200, 0.0285, 1.0), (0.0335, 0.0285, 1.0), (0.0355, 0.0276, 0.7), (0.0372, 0.0252, 0.2),
                   (0.0385, 0.0215), (0.0390, 0.0200), (0.0390, 0.0176), (0.0386, 0.0172), (0.0386, 0.0158),
                   (0.0390, 0.0154), (0.0390, 0.0)], -1, 144, 0, flutes=24, fdepth=0.0022)
        bm_box(bm, (-0.0011, -0.03925, 0.0040), (0.0011, -0.0388, 0.0148), 1)     # indicator inlay, points up
    kn = mesh_obj('Door_Lock_Knob', col, knob, [m['spun'], m['inlay']], lz, 30)
    kn.rotation_mode = 'XYZ'
    _driver(kn.driver_add('rotation_euler', 1), ctrl, 'lock_turn', f'{math.pi / 2:.6f}*m')
    moving.append(kn)

    # thumbturn, room side, on the same spindle
    tz = Vector((SX, LY1, LOCK_Z))
    moving.append(mesh_obj('Door_Thumbturn_Rose', col, lambda bm: lathe(bm, rose_profile(0.026), 1, 64),
                           [m['spun']], tz, 30))

    def turn(bm):
        lathe(bm, [(0.0085, 0.0085), (0.0160, 0.0085)], 1, 32, 0)
        bm_box(bm, (-0.0052, 0.0135, -0.0215), (0.0052, 0.0345, 0.0215), 0)
    tt = mesh_obj('Door_Thumbturn', col, turn, [m['spun']], tz)
    bevel_mod(tt, 0.0045, 4, 30)
    tt.rotation_mode = 'XYZ'
    _driver(tt.driver_add('rotation_euler', 1), ctrl, 'lock_turn', f'{math.pi / 2:.6f}*m')
    moving.append(tt)

    # forend on the lock edge (0.5 mm proud), latch and deadbolt through it
    fz0, fz1 = HANDLE_Z - 0.075, LOCK_Z + 0.075

    def forend(bm):
        bm_box(bm, (LX1 - 0.0005, YC - 0.012, fz0), (LX1 + 0.0005, YC + 0.012, fz1))
    fe = mesh_obj('Door_Forend', col, forend, [m['brushed'], m['inlay']])
    holes = [((YC - 0.0095, HANDLE_Z - 0.0155), (YC + 0.0095, HANDLE_Z + 0.0155)),
             ((YC - 0.0085, LOCK_Z - 0.0205), (YC + 0.0085, LOCK_Z + 0.0205))]
    cut = [box_obj(f'cut_forend{i}', col, (LX1 - 0.01, a[0], a[1]), (LX1 + 0.01, b[0], b[1]), [])
           for i, (a, b) in enumerate(holes)]
    for c in cut:
        col.objects.unlink(c)
    apply_bool(fe, cut)
    uv_world(fe, lambda p, co: (co.z, co.y))
    bevel_mod(fe, 0.0005, 1)
    moving.append(fe)
    bm = bmesh.new()
    for z in (fz0 + 0.016, fz1 - 0.016):
        screw(bm, (LX1 + 0.0005, YC, z), (1, 0, 0), 0.003)
    moving.append(obj_from_bm('Door_Forend_Screws', col, bm, [m['bright'], m['inlay']]))

    # latch: bevelled face toward the passage (the leaf closes toward -y)
    def latch(bm):
        prism(bm, [(-0.030, -0.009), (0.0, -0.009), (LATCH_THROW - 0.001, -0.002), (LATCH_THROW - 0.001, 0.009),
                   (-0.030, 0.009)], -0.015, 0.015)
    la = mesh_obj('Door_Latch', col, latch, [m['bright']], (LX1, YC, HANDLE_Z))
    bevel_mod(la, 0.0007, 1)
    _driver(la.driver_add('location', 0), ctrl, 'handle', f'{LX1:.6f}-{LATCH_THROW:.6f}*m')

    def bolt(bm):
        bm_box(bm, (-0.040, -0.008, -0.020), (BOLT_THROW, 0.008, 0.020))
    bo = mesh_obj('Door_Deadbolt', col, bolt, [m['bright']], (LX1, YC, LOCK_Z))
    bevel_mod(bo, 0.0012, 2)
    _driver(bo.driver_add('location', 0), ctrl, 'lock_turn', f'{LX1:.6f}-{BOLT_THROW:.6f}*m')
    moving += [la, bo]
    build_hardware.bolt, build_hardware.latch = bo, la

    for o in moving:
        parent_keep(o, leaf)


def _driver(fc, ctrl, prop, expr, pin=None, shoe=None):
    """Scripted driver, m = ctrl[prop]; with pin/shoe also px, py (pin's world xy) and d (pin-to-shoe distance)."""
    d = fc.driver
    d.type = 'SCRIPTED'
    v = d.variables.new()
    v.name, v.type = 'm', 'SINGLE_PROP'
    v.targets[0].id_type = 'OBJECT'
    v.targets[0].id = ctrl
    v.targets[0].data_path = f'["{prop}"]'
    if pin is not None:
        for name, ch in (('px', 'LOC_X'), ('py', 'LOC_Y')):
            v = d.variables.new()
            v.name, v.type = name, 'TRANSFORMS'
            v.targets[0].id = pin
            v.targets[0].transform_type, v.targets[0].transform_space = ch, 'WORLD_SPACE'
        v = d.variables.new()
        v.name, v.type = 'd', 'LOC_DIFF'
        v.targets[0].id, v.targets[1].id = pin, shoe
        v.targets[0].transform_space = v.targets[1].transform_space = 'WORLD_SPACE'
    d.expression = expr
    if not d.is_simple_expression:
        log('WARNING: driver needs Python:', expr[:80])
    return fc


def closer_exprs():
    """Main arm angle (relative to the leaf) and forearm angle (world) of the overhead closer. Variables: m = open,
    px/py = the pinion's world position, d = pinion-to-shoe distance; the elbow is where the arm circles meet."""
    sx, sy, l1, l2 = CLOSER_S.x, CLOSER_S.y, ARM_L1, ARM_L2
    phi = f'atan2({sy:.5f}-py,{sx:.5f}-px)'
    main = f'{phi}+acos(({l1 * l1 - l2 * l2:.5f}+d*d)/({2 * l1:.4f}*d))-{OPEN_MAX:.6f}*m'
    fore = f'{phi}+{math.pi:.6f}-acos(({l2 * l2 - l1 * l1:.5f}+d*d)/({2 * l2:.4f}*d))'
    return main, fore


def build_closer(col, m, leaf, ctrl):
    bx0, bx1 = HINGE.x + 0.060, HINGE.x + 0.330
    bz0, bz1 = LZ1 - 0.072, LZ1 - 0.010

    def body(bm):
        bm_box(bm, (bx0, LY1, bz0), (bx1, LY1 + 0.048, bz1))
    bd = mesh_obj('Door_Closer_Body', col, body, [m['satin']])
    bevel_mod(bd, 0.006, 4, 30)
    bm = bmesh.new()                                     # back plate, pinion, two regulating valves on the end
    bm_box(bm, (bx0 - 0.006, LY1, bz0 - 0.004), (bx1 + 0.006, LY1 + 0.004, bz1 + 0.002), 0)
    p = CLOSER_P
    bm_cyl(bm, (p.x, p.y, bz1 - 0.002), (p.x, p.y, ZA - 0.010), 0.0095, 32, 1)
    bm_cyl(bm, (p.x, p.y, ZA - 0.010), (p.x, p.y, ZA + 0.012), 0.0062, 4, 1)          # square pinion end
    for z in (bz0 + 0.020, bz0 + 0.040):
        bm_cyl(bm, (bx1 - 0.001, LY1 + 0.024, z), (bx1 + 0.0012, LY1 + 0.024, z), 0.0032, 16, 1)
        bm_box(bm, (bx1 + 0.0008, LY1 + 0.0235, z - 0.0022), (bx1 + 0.0013, LY1 + 0.0245, z + 0.0022), 2)
    parts = finish(obj_from_bm('Door_Closer_Parts', col, bm, [m['satin'], m['bright'], m['inlay']]), 40)
    for o in (bd, parts):
        parent_keep(o, leaf)

    # main arm: pressed-steel bar on the pinion, broad face vertical
    def arm(bm):
        bm_box(bm, (-0.013, -0.0038, -0.010), (ARM_L1 + 0.011, 0.0038, 0.010), 0)
        bm_cyl(bm, (ARM_L1, 0, -0.011), (ARM_L1, 0, ZF - ZA + 0.009), 0.0042, 16, 1)    # elbow pin
        bm_cyl(bm, (0, 0, 0.010), (0, 0, 0.0135), 0.0058, 16, 1)                          # pinion screw head
    ma = mesh_obj('Door_Closer_Arm', col, arm, [m['satin'], m['bright']], (p.x, p.y, ZA), 40)
    bevel_mod(ma, 0.0025, 2, 30)
    ma.rotation_mode = 'XYZ'
    parent_keep(ma, leaf)
    # helper empties at arm height: the pinion rides on the leaf, the shoe pivot is fixed
    pin = bpy.data.objects.new('Door_Closer_Pinion_Pt', None)
    shoe_pt = bpy.data.objects.new('Door_Closer_Shoe_Pt', None)
    for o, loc in ((pin, (p.x, p.y, ZF)), (shoe_pt, (CLOSER_S.x, CLOSER_S.y, ZF))):
        o.empty_display_size = 0.02
        o.location = loc
        col.objects.link(o)
    bpy.context.view_layer.update()
    parent_keep(pin, leaf)
    main_expr, fore_expr = closer_exprs()
    _driver(ma.driver_add('rotation_euler', 2), ctrl, 'open', main_expr, pin, shoe_pt)

    # forearm: rod with an adjusting sleeve and eyes at both ends
    def fore(bm):
        bm_cyl(bm, (0.008, 0, 0), (ARM_L2 - 0.008, 0, 0), 0.0055, 20, 0)
        bm_cyl(bm, (0.030, 0, 0), (0.105, 0, 0), 0.0074, 24, 0)
        for x in (0.0, ARM_L2):
            bm_cyl(bm, (x, 0, -0.0045), (x, 0, 0.0045), 0.0090, 24, 0)
    fa = mesh_obj('Door_Closer_Forearm', col, fore, [m['satin']], (CLOSER_S.x, CLOSER_S.y, ZF), 40)
    fa.rotation_mode = 'XYZ'
    _driver(fa.driver_add('rotation_euler', 2), ctrl, 'open', fore_expr, pin, shoe_pt)

    # shoe on the frame head's room face
    def shoe(bm):
        s = CLOSER_S
        bm_box(bm, (s.x - 0.026, YR + 0.003, ZF - 0.016), (s.x + 0.026, s.y - 0.0055, ZF + 0.014), 0)
        bm_cyl(bm, (s.x, s.y, ZF - 0.012), (s.x, s.y, ZF - 0.0047), 0.0095, 24, 0)
        bm_cyl(bm, (s.x, s.y, ZF - 0.012), (s.x, s.y, ZF + 0.0065), 0.0042, 16, 1)
        for x in (s.x - 0.017, s.x + 0.017):
            screw(bm, (x, s.y - 0.0055, ZF), (0, 1, 0), 0.0028, 1, 2)
    sh = mesh_obj('Door_Closer_Shoe', col, shoe, [m['satin'], m['bright'], m['inlay']], smooth_deg=40)
    bevel_mod(sh, 0.0015, 2, 30)
    return ma, fa


def set_ctrl(ctrl, **vals):
    """Set Door_Ctrl props and re-evaluate the drivers (a prop set from Python does not tag the depsgraph)."""
    for k, v in vals.items():
        ctrl[k] = float(v)
    ctrl.update_tag()
    sc = bpy.context.scene
    sc.frame_set(sc.frame_current)
    bpy.context.view_layer.update()


def check(ctrl, leaf, ma, fa, bolt, latch):
    """Evaluate a few door states: leaf angle, closer elbow mismatch, latch and bolt travel."""
    worst, elbow_y = 0.0, 9.0
    for v in (0.0, 0.25, 0.5, 0.75, 1.0):
        set_ctrl(ctrl, open=v)
        a = ma.matrix_world @ Vector((ARM_L1, 0, 0))
        b = fa.matrix_world @ Vector((ARM_L2, 0, 0))
        worst = max(worst, (a.xy - b.xy).length)
        elbow_y = min(elbow_y, a.y)
    ang = math.degrees(leaf.matrix_world.to_euler().z)
    set_ctrl(ctrl, open=0.0, lock_turn=1.0, handle=1.0)
    bx, lx = bolt.matrix_world.translation.x, latch.matrix_world.translation.x
    set_ctrl(ctrl, lock_turn=0.0, handle=0.0)
    log(f'open=1 -> leaf {ang:.1f} deg; closer elbow mismatch {worst * 1000:.2f} mm, elbow y >= {elbow_y:.3f}; '
        f'bolt back {(bolt.matrix_world.translation.x - bx) * 1000:.1f} mm, '
        f'latch back {(latch.matrix_world.translation.x - lx) * 1000:.1f} mm')


def build_room_spill(col, ctrl):
    """Warm spill on the room floor behind the door: the desk-lamp glow that shows as a line under the closed door
    (the room's own lights come in a later part; room_glow 0..1 dims it)."""
    li = bpy.data.lights.new('Door_Room_Spill', 'AREA')
    li.shape, li.size, li.size_y = 'RECTANGLE', 1.4, 0.8
    li.color = (1.0, 0.72, 0.46)
    li.energy = 0.0
    ob = bpy.data.objects.new('Door_Room_Spill', li)
    ob.location = (DOOR['x'] + 0.1, YR + 0.75, FLOOR + 0.9)
    ob.rotation_euler = (math.radians(-28.0), 0.0, 0.0)     # tilted toward the door
    col.objects.link(ob)
    _driver(li.driver_add('energy'), ctrl, 'room_glow', '60.0*m')
    return ob


def main():
    if not bpy.data.filepath.lower().endswith('intro.blend'):
        raise SystemExit('open assets-src/blender/intro/intro.blend first')
    col = clear_door()
    ctrl = bpy.data.objects.new('Door_Ctrl', None)
    ctrl.empty_display_size = 0.15
    ctrl.location = (DOOR['x'], YR + 0.25, Z1 + 0.25)
    col.objects.link(ctrl)
    for k in ('open', 'lock_turn', 'handle', 'room_glow'):
        ctrl[k] = 1.0 if k == 'room_glow' else 0.0
        ctrl.id_properties_ui(k).update(min=0.0, max=1.0, soft_min=0.0, soft_max=1.0)

    m = build_materials()
    build_frame(col, m)
    leaf = build_leaf(col, m)
    _driver(leaf.driver_add('rotation_euler', 2), ctrl, 'open', f'{OPEN_MAX:.6f}*m')
    build_hinges(col, m, leaf)
    build_hardware(col, m, leaf, ctrl)
    ma, fa = build_closer(col, m, leaf, ctrl)
    build_room_spill(col, ctrl)
    check(ctrl, leaf, ma, fa, build_hardware.bolt, build_hardware.latch)
    log(f'leaf {LX1 - LX0:.3f} x {LZ1 - LZ0:.3f} x {LT:.3f} m, hinge axis ({HINGE.x:.4f}, {HINGE.y:.4f}), '
        f'gap under {(LZ0 - FLOOR - THRESH_T) * 1000:.0f} mm')

    bpy.ops.file.make_paths_relative()
    bpy.ops.wm.save_mainfile(compress=True)
    log(f'saved {bpy.data.filepath} ({len(col.all_objects)} objects in Door)')


if __name__ == '__main__':
    main()
