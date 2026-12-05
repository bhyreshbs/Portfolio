"""Intro part 01: close the workbench room and build the home hallway behind its front wall (intro-plan.html).

Run headless after intro-setup.py:
  blender.exe -b assets-src/blender/intro/intro.blend --python scripts/assets/intro-part01.py

Every run empties the collections this part owns (Room_Extension, Passage, Photos, Props, Lights_Intro, Haze) and
rebuilds them, so the script is the source of truth. workbench.blend is only linked, never touched. (Haze is left
empty: the hallway has clean air. The collection stays owned so builds from the bunker version are cleared.)

The hallway is part of the same house as the room: it reuses the room's linked materials (grey plaster walls and
ceiling, the large-format tiled floor, the dark skirting), so the colours match exactly. Lights, all driven from the
Intro_Lights_Ctrl empty (custom props 0..1, animated by later parts):
  downlights      four recessed, deep-baffle LED downlights (2700 K) down the middle of the ceiling; each trim also
                  has its own 'lamp_on' prop so they can come on one by one
  footlights      four wedge step lights low on the right wall that wash the floor
  picture_lights  a slim picture light over each of the six photos
Props: a two-rocker light switch by the door and a coir doormat outside it.

Coordinates are Blender's (z up; code/three.js is x, -z, y). The room floor is z = -0.75.
Photos: files in assets-src/intro/photos/ (sorted by name) go into the six frames at their real aspect ratio; without
them the frames hold neutral placeholders.
"""
import glob
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PHOTOS = os.path.join(ROOT, 'assets-src', 'intro', 'photos')

# ---- layout (metres) ---------------------------------------------------------------------------------------------
FLOOR = -0.75
ROOM = dict(x0=-0.72, x1=3.0, y0=-3.5, y1=0.325, top=FLOOR + 2.9)      # room 3.72 x 3.825, ceiling 2.9 m
DOOR = dict(x=0.72, w=1.10, h=2.15)                                     # structural opening; part 02 fills it
DOOR_ARCH = 0.05                                                        # door frame's flange on the room face (part 02)
DOOR_ARCH_P = 0.065                                                     # architrave on the hallway face (part 02)
WALL_T = 0.35                                                           # wall between room and hallway
PX0, PX1 = DOOR['x'] - 0.70, DOOR['x'] + 0.70                           # hallway 1.4 m wide
PY0 = ROOM['y0'] - WALL_T                                               # hallway starts at the wall's outer face
PY1 = PY0 - 6.0                                                         # 6 m long
PTOP = FLOOR + 2.6                                                      # 2.6 m ceiling
STUB_Y = (PY1, PY1 + 1.4)                                               # far end turns left into a 2 m dark stub
STUB_X0 = PX0 - 2.0
PLASTER_U, PLASTER_V = 0.6638, 0.6666                                   # workbench plaster UV units per metre
FLOOR_MAT = 'Room_Floor'                                                # the room's tiles (linked)
DOWN_Y = [-4.6, -6.1, -7.6, -9.1]                                       # recessed downlights every 1.5 m
DOWN_HOLE = 0.0375                                                      # 75 mm ceiling cut-out
DOWN_W, DOWN_BEAM = 260.0, 72.0                                         # spot watts each, beam angle
DOWN_COLOR = (1.0, 0.80, 0.60)                                          # ~2700 K
FOOT_Y = [-4.85, -6.35, -7.85, -9.35]                                   # step lights, between the downlights
FOOT_Z, FOOT_W = FLOOR + 0.32, 4.0
SWITCH = (PY0 - 0.20, FLOOR + 1.15)                                     # light switch (y, z) on the right wall
MAT_SIZE = (0.80, 0.50, 0.016)                                          # coir doormat outside the door
FRAMES = [('L', -5.0), ('R', -5.6), ('L', -6.2), ('R', -6.8), ('L', -7.4), ('R', -8.0)]
FRAME_Z = FLOOR + 1.55                                                  # photo centres at eye height

OWNED = ['Room_Extension', 'Passage', 'Photos', 'Props', 'Lights_Intro', 'Haze']

def log(*a):
    print('[intro-part01]', *a, flush=True)


# ---- node helpers ------------------------------------------------------------------------------------------------
def sock(node, name, kind=None, out=False):
    socks = node.outputs if out else node.inputs
    for want_enabled in (True, False):
        for s in socks:
            if s.name == name and (kind is None or s.type == kind) and (s.enabled or not want_enabled):
                return s
    raise KeyError(f'{node.bl_idname}: no socket {name} {kind or ""}')


def feed(nt, s, v):
    if isinstance(v, bpy.types.NodeSocket):
        nt.links.new(v, s)
    else:
        s.default_value = v


def N(nt, typ, ins=None, **attrs):
    n = nt.nodes.new(typ)
    for k, v in attrs.items():
        setattr(n, k, v)
    for k, v in (ins or {}).items():
        name, kind = k if isinstance(k, tuple) else (k, None)
        feed(nt, sock(n, name, kind), v)
    return n


def O(node, name, kind=None):
    return sock(node, name, kind, out=True)


def M(nt, op, a, b=None, c=None, clamp=False):
    n = nt.nodes.new('ShaderNodeMath')
    n.operation, n.use_clamp = op, clamp
    for i, v in enumerate((a, b, c)):
        if v is not None:
            feed(nt, n.inputs[i], v)
    return n.outputs[0]


def VM(nt, op, a, b=None):
    n = nt.nodes.new('ShaderNodeVectorMath')
    n.operation = op
    for i, v in enumerate((a, b)):
        if v is not None:
            feed(nt, n.inputs[i], v)
    return n.outputs['Value'] if op in ('LENGTH', 'DOT_PRODUCT', 'DISTANCE') else n.outputs['Vector']


def MR(nt, v, a, b, c=0.0, d=1.0, smooth=True):
    n = N(nt, 'ShaderNodeMapRange', interpolation_type='SMOOTHSTEP' if smooth else 'LINEAR', clamp=True)
    for name, val in (('Value', v), ('From Min', a), ('From Max', b), ('To Min', c), ('To Max', d)):
        feed(nt, sock(n, name, 'VALUE'), val)
    return O(n, 'Result')


def MIX(nt, fac, a, b, blend='MIX'):
    n = N(nt, 'ShaderNodeMix', data_type='RGBA', blend_type=blend, clamp_result=True)
    feed(nt, sock(n, 'Factor', 'VALUE'), fac)
    feed(nt, sock(n, 'A', 'RGBA'), a)
    feed(nt, sock(n, 'B', 'RGBA'), b)
    return O(n, 'Result', 'RGBA')


def NOISE(nt, vec, scale, detail=4.0, rough=0.55):
    return O(N(nt, 'ShaderNodeTexNoise', {'Vector': vec, 'Scale': scale, 'Detail': detail, 'Roughness': rough}),
             'Factor')


def new_mat(name):
    m = bpy.data.materials.get(name)
    if m is not None:
        bpy.data.materials.remove(m)
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = N(nt, 'ShaderNodeOutputMaterial')
    return m, nt, out


def image(path, noncolor=False):
    im = bpy.data.images.load(path, check_existing=True)
    if noncolor:
        im.colorspace_settings.name = 'Non-Color'
    return im


def principled(nt, out, **ins):
    b = N(nt, 'ShaderNodeBsdfPrincipled')
    for k, v in ins.items():
        feed(nt, sock(b, k.replace('_', ' ')), v)
    nt.links.new(O(b, 'BSDF'), sock(out, 'Surface'))
    return b


# ---- materials ---------------------------------------------------------------------------------------------------
def mat_simple(name, color, rough, metal=0.0, coat=0.0, noise_rough=0.0, noise_scale=40.0, bump=0.0):
    m, nt, out = new_mat(name)
    r = rough
    if noise_rough or bump:
        co = O(N(nt, 'ShaderNodeTexCoord'), 'Object')
        nz = NOISE(nt, co, noise_scale, 6.0, 0.6)
        if noise_rough:
            r = MR(nt, nz, 0.3, 0.7, rough - noise_rough, rough + noise_rough, False)
    b = principled(nt, out, Base_Color=(*color, 1), Roughness=r, Metallic=metal, Coat_Weight=coat)
    if bump:
        nt.links.new(O(N(nt, 'ShaderNodeBump', {'Height': nz, 'Distance': bump}), 'Normal'), sock(b, 'Normal'))
    return m


def mat_powder(name, color=(0.018, 0.018, 0.02), rough=0.42):
    """Powder coat: orange-peel micro bump, slightly glossier on the edges where hands polish it."""
    m, nt, out = new_mat(name)
    co = O(N(nt, 'ShaderNodeTexCoord'), 'Object')
    peel = NOISE(nt, co, 900.0, 2.0, 0.5)
    b = principled(nt, out, Base_Color=(*color, 1), Roughness=MR(nt, peel, 0.3, 0.7, rough - 0.04, rough + 0.04),
                   Coat_Weight=0.0)
    nt.links.new(O(N(nt, 'ShaderNodeBump', {'Height': peel, 'Distance': 0.00015, 'Strength': 0.6}), 'Normal'),
                 sock(b, 'Normal'))
    return m


def mat_flat_glass(name):
    """Picture glass without refraction (a flat pane shows none): transmitted light + Fresnel reflection + dust."""
    m, nt, out = new_mat(name)
    co = O(N(nt, 'ShaderNodeTexCoord'), 'Object')
    dust = MR(nt, NOISE(nt, co, 140.0, 8.0, 0.7), 0.62, 0.80)
    smudge = MR(nt, NOISE(nt, co, 9.0, 3.0, 0.5), 0.55, 0.75)
    refl = N(nt, 'ShaderNodeBsdfPrincipled', {'Base Color': (0, 0, 0, 1), 'IOR': 1.52,
                                             'Roughness': M(nt, 'ADD', 0.02, M(nt, 'MULTIPLY', smudge, 0.12))})
    tr = N(nt, 'ShaderNodeBsdfTransparent', {'Color': (0.92, 0.93, 0.92, 1)})
    add = N(nt, 'ShaderNodeAddShader')
    nt.links.new(O(tr, 'BSDF'), add.inputs[0])
    nt.links.new(O(refl, 'BSDF'), add.inputs[1])
    dust_b = N(nt, 'ShaderNodeBsdfDiffuse', {'Color': (0.6, 0.6, 0.58, 1)})
    mix = N(nt, 'ShaderNodeMixShader')
    feed(nt, mix.inputs[0], M(nt, 'MULTIPLY', dust, 0.12))
    nt.links.new(O(add, 'Shader'), mix.inputs[1])
    nt.links.new(O(dust_b, 'BSDF'), mix.inputs[2])
    nt.links.new(O(mix, 'Shader'), sock(out, 'Surface'))
    return m


def mat_emit_attr(name, color, strength, attr='emit'):
    """Emitter whose strength follows the object's custom property (driven from Intro_Lights_Ctrl)."""
    m, nt, out = new_mat(name)
    a = O(N(nt, 'ShaderNodeAttribute', attribute_type='OBJECT', attribute_name=attr), 'Factor')
    e = N(nt, 'ShaderNodeEmission', {'Color': (*color, 1), 'Strength': M(nt, 'MULTIPLY', a, strength)})
    nt.links.new(O(e, 'Emission'), sock(out, 'Surface'))
    return m


def mat_photo(name, path):
    m, nt, out = new_mat(name)
    uv = O(N(nt, 'ShaderNodeTexCoord'), 'UV')
    if path:
        col = O(N(nt, 'ShaderNodeTexImage', {'Vector': uv}, image=image(path), extension='EXTEND'), 'Color')
    else:  # neutral placeholder: a dark gradient print, so the lighting can be judged before the real photos arrive
        g = O(N(nt, 'ShaderNodeSeparateXYZ', {'Vector': uv}), 'Y')
        col = MIX(nt, g, (0.05, 0.05, 0.055, 1), (0.16, 0.16, 0.17, 1))
        col = MIX(nt, M(nt, 'MULTIPLY', NOISE(nt, uv, 3.0, 4.0), 0.4), col, (0.10, 0.10, 0.11, 1))
    principled(nt, out, Base_Color=col, Roughness=0.62, Specular_IOR_Level=0.35)
    return m


def mat_mount(name):
    m, nt, out = new_mat(name)
    co = O(N(nt, 'ShaderNodeTexCoord'), 'Object')
    fib = NOISE(nt, co, 2200.0, 4.0, 0.6)
    b = principled(nt, out, Base_Color=(0.80, 0.79, 0.75, 1), Roughness=0.93, Sheen_Weight=0.15)
    nt.links.new(O(N(nt, 'ShaderNodeBump', {'Height': fib, 'Distance': 0.0002, 'Strength': 0.5}), 'Normal'),
                 sock(b, 'Normal'))
    return m

def mat_coir(name, size):
    """Coir doormat: stiff brown fibre ends (Voronoi cells), clumped tufts, a darker woven border, grit, and the black
    PVC backing showing on the sides. Object coordinates: the mat's origin is its centre."""
    w, d, t = size
    m, nt, out = new_mat(name)
    co = O(N(nt, 'ShaderNodeTexCoord'), 'Object')
    sep = N(nt, 'ShaderNodeSeparateXYZ', {'Vector': co})
    X, Y, Z = O(sep, 'X'), O(sep, 'Y'), O(sep, 'Z')
    vor = N(nt, 'ShaderNodeTexVoronoi', {'Vector': VM(nt, 'MULTIPLY', co, (1.0, 1.0, 0.2)), 'Scale': 420.0})
    tip = MR(nt, O(vor, 'Distance'), 0.0, 0.55, 1.0, 0.0, False)
    cell = O(N(nt, 'ShaderNodeSeparateColor', {'Color': O(vor, 'Color')}), 'Red')
    clump = NOISE(nt, co, 16.0, 5.0, 0.6)
    col = MIX(nt, cell, (0.17, 0.095, 0.040, 1), (0.40, 0.25, 0.11, 1))
    col = MIX(nt, MR(nt, clump, 0.35, 0.70, 0.0, 0.55), col, (0.45, 0.40, 0.36, 1), 'MULTIPLY')
    border = M(nt, 'MAXIMUM', MR(nt, M(nt, 'ABSOLUTE', X), w / 2 - 0.040, w / 2 - 0.036),
               MR(nt, M(nt, 'ABSOLUTE', Y), d / 2 - 0.040, d / 2 - 0.036))
    col = MIX(nt, M(nt, 'MULTIPLY', border, 0.75), col, (0.06, 0.035, 0.017, 1))
    grit = MR(nt, NOISE(nt, co, 70.0, 6.0, 0.7), 0.70, 0.76)
    col = MIX(nt, M(nt, 'MULTIPLY', grit, 0.5), col, (0.30, 0.29, 0.27, 1))
    backing = MR(nt, Z, -t / 2 + 0.0045, -t / 2 + 0.0035)
    col = MIX(nt, backing, col, (0.012, 0.012, 0.012, 1))
    height = M(nt, 'ADD', M(nt, 'MULTIPLY', tip, 0.6), M(nt, 'MULTIPLY', clump, 0.4))
    bump = N(nt, 'ShaderNodeBump', {'Height': height, 'Distance': 0.0025, 'Strength': 1.0})
    principled(nt, out, Base_Color=col, Roughness=M(nt, 'SUBTRACT', 0.9, M(nt, 'MULTIPLY', backing, 0.35)),
               Sheen_Weight=0.35, Normal=O(bump, 'Normal'))
    return m




# ---- mesh helpers ------------------------------------------------------------------------------------------------
def obj_from_bm(name, col, bm, mats, matrix=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    if matrix is not None:
        ob.matrix_world = matrix
    return ob


def bm_box(bm, mn, mx, mat=0):
    r = bmesh.ops.create_cube(bm, size=1.0)
    c = [(a + b) / 2 for a, b in zip(mn, mx)]
    s = [b - a for a, b in zip(mn, mx)]
    for v in r['verts']:
        v.co = Vector((c[0] + v.co.x * s[0], c[1] + v.co.y * s[1], c[2] + v.co.z * s[2]))
    for f in {f for v in r['verts'] for f in v.link_faces}:
        f.material_index = mat
    return r['verts']


def bm_quad(bm, pts, normal, mat=0):
    f = bm.faces.new([bm.verts.new(p) for p in pts])
    f.material_index = mat
    f.normal_update()
    if f.normal.dot(Vector(normal)) < 0:
        f.normal_flip()
    return f


def bm_cyl(bm, a, b, r, seg=24, mat=0, r2=None):
    a, b = Vector(a), Vector(b)
    d = b - a
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    mtx = Matrix.Translation((a + b) / 2) @ rot
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r,
                                radius2=r if r2 is None else r2, depth=d.length, matrix=mtx)
    for f in {f for v in res['verts'] for f in v.link_faces}:
        f.material_index = mat
    return res['verts']


def box_obj(name, col, mn, mx, mats):
    bm = bmesh.new()
    bm_box(bm, mn, mx)
    return obj_from_bm(name, col, bm, mats)


def apply_bool(base, cutters, solver='EXACT'):
    """Subtract cutter objects from base and bake the result into its mesh (cutters are deleted)."""
    scene_col = bpy.context.scene.collection
    for c in cutters:
        if c.name not in scene_col.objects:
            scene_col.objects.link(c)
        c.hide_render = True
    for i, c in enumerate(cutters):
        md = base.modifiers.new(f'cut{i}', 'BOOLEAN')
        md.operation, md.object = 'DIFFERENCE', c
        try:
            md.solver = solver
        except TypeError:
            pass
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(base.evaluated_get(dg))
    for md in list(base.modifiers):
        if md.type == 'BOOLEAN':
            base.modifiers.remove(md)
    old, base.data = base.data, me
    me.name = old.name
    for m in old.materials:
        if m.name not in [x.name for x in me.materials if x]:
            me.materials.append(m)
    bpy.data.meshes.remove(old)
    for c in cutters:
        cme = c.data
        bpy.data.objects.remove(c, do_unlink=True)
        bpy.data.meshes.remove(cme)


def uv_world(ob, fn):
    """UVMap from world position (objects here sit at identity): fn(face, co) -> (u, v)."""
    me = ob.data
    uvl = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = fn(p, co)


def metres_uv(p, co):
    n = p.normal
    ax = max(range(3), key=lambda i: abs(n[i]))
    return (co.y, co.z) if ax == 0 else (co.x, co.z) if ax == 1 else (co.x, co.y)


def tube(name, col, pts, radius, mat, cyclic=False, res=3):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth, cu.bevel_resolution = radius, res
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for p, c in zip(sp.points, pts):
        p.co = (c[0], c[1], c[2], 1.0)
    sp.use_cyclic_u = cyclic
    cu.materials.append(mat)
    ob = bpy.data.objects.new(name, cu)
    col.objects.link(ob)
    return ob


def fillet(points, r, steps=8):
    """Polyline with every corner replaced by a bend of radius ~r (conduit is bent, not mitred)."""
    pts = [Vector(p) for p in points]
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        p0, p1, p2 = pts[i - 1], pts[i], pts[i + 1]
        d0, d2 = (p0 - p1).normalized(), (p2 - p1).normalized()
        ang = d0.angle(d2)
        t = min(r / math.tan(ang / 2), (p0 - p1).length * 0.45, (p2 - p1).length * 0.45)
        a, b = p1 + d0 * t, p1 + d2 * t
        for k in range(steps + 1):
            s = k / steps
            out.append((1 - s) ** 2 * a + 2 * (1 - s) * s * p1 + s * s * b)
    out.append(pts[-1])
    return out


def bevel_mod(ob, width, segs=2, angle=40):
    md = ob.modifiers.new('Bevel', 'BEVEL')
    md.width, md.segments, md.limit_method = width, segs, 'ANGLE'
    md.angle_limit = math.radians(angle)
    md.harden_normals = False
    return md


def smooth(ob):
    for p in ob.data.polygons:
        p.use_smooth = True


def drive(id_block, path, ctrl, prop, expr, extra=None):
    fc = id_block.driver_add(path)
    d = fc.driver
    d.type = 'SCRIPTED'
    for nm, (tid, tprop) in {'m': (ctrl, prop), **(extra or {})}.items():
        v = d.variables.new()
        v.name, v.type = nm, 'SINGLE_PROP'
        v.targets[0].id_type = 'OBJECT'
        v.targets[0].id = tid
        v.targets[0].data_path = f'["{tprop}"]'
    d.expression = expr  # plain arithmetic: Blender's simple-expression evaluator runs it without Python


# ---- build -------------------------------------------------------------------------------------------------------
def clear_owned():
    for name in OWNED:
        col = bpy.data.collections[name]
        for o in list(col.all_objects):
            bpy.data.objects.remove(o, do_unlink=True)
        for c in list(col.children):
            bpy.data.collections.remove(c)
    bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=False, do_recursive=True)


def linked_material(name):
    return next(m for m in bpy.data.materials if m.name == name and m.library is not None)


def skirting_section():
    """Depth, height and bevel of the room's own skirting (linked), so the hallway's matches it exactly."""
    sk = bpy.data.objects['Skirting']
    xs = [(sk.matrix_world @ v.co) for v in sk.data.vertices]
    depth = max(v.x for v in xs if v.x < ROOM['x0'] + 0.1) - ROOM['x0']
    height = max(v.z for v in xs) - FLOOR
    return depth, height, next((md for md in sk.modifiers if md.type == 'BEVEL'), None)


def skirting_obj(name, col, mat, boxes):
    depth, height, src_bev = skirting_section()
    bm = bmesh.new()
    for (x0, y0), (x1, y1) in boxes(depth):
        bm_box(bm, (x0, y0, FLOOR), (x1, y1, FLOOR + height))
    ob = obj_from_bm(name, col, bm, [mat])
    if src_bev:
        md = bevel_mod(ob, src_bev.width, src_bev.segments)
        md.limit_method = src_bev.limit_method
    return ob, depth, height


def plaster_uv(p, co):
    u, v = metres_uv(p, co)
    return (u * PLASTER_U, v * PLASTER_V)


def build_room(col, mats):
    plaster, plaster_back, skirting = mats
    # front wall: a slab between room and hallway, with the door's structural opening; plaster on every face
    wall = box_obj('Front_Wall', col, (ROOM['x0'], PY0, FLOOR), (ROOM['x1'], ROOM['y0'], ROOM['top']), [plaster])
    cut = box_obj('cut_door', col, (DOOR['x'] - DOOR['w'] / 2, PY0 - 0.1, FLOOR - 0.1),
                  (DOOR['x'] + DOOR['w'] / 2, ROOM['y0'] + 0.1, FLOOR + DOOR['h']), [])
    col.objects.unlink(cut)
    apply_bool(wall, [cut])
    for p in wall.data.polygons:
        p.material_index = 0
    uv_world(wall, lambda p, co: ((co.x - ROOM['x0']) * PLASTER_U, (co.z - FLOOR) * PLASTER_V)
             if p.normal.y > 0.9 else plaster_uv(p, co))

    bm = bmesh.new()
    x, y0, y1, z0, z1 = ROOM['x1'], ROOM['y0'], ROOM['y1'], FLOOR, ROOM['top']
    bm_quad(bm, [(x, y0, z0), (x, y1, z0), (x, y1, z1), (x, y0, z1)], (-1, 0, 0))
    right = obj_from_bm('Right_Wall', col, bm, [plaster_back])
    uv_world(right, lambda p, co: ((co.y - ROOM['y0']) * PLASTER_U, (co.z - FLOOR) * PLASTER_V))

    bm = bmesh.new()
    x0, x1, z = ROOM['x0'], ROOM['x1'], ROOM['top']
    bm_quad(bm, [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], (0, 0, -1))
    ceil = obj_from_bm('Room_Ceiling', col, bm, [plaster_back])
    uv_world(ceil, lambda p, co: ((co.x - ROOM['x0']) * PLASTER_U, (co.y - ROOM['y0']) * PLASTER_U))

    # skirting continues along the front wall (both sides of the door) and the right wall, same section as the room's
    dl, dr = DOOR['x'] - DOOR['w'] / 2, DOOR['x'] + DOOR['w'] / 2
    _, d, h = skirting_obj('Skirting_Ext', col, skirting, lambda d: [
        ((ROOM['x0'], y0), (dl - DOOR_ARCH, y0 + d)),            # stops at the frame flange
        ((dr + DOOR_ARCH, y0), (x1, y0 + d)),
        ((x1 - d, y0 + d), (x1, y1))])
    log(f'room closed: skirting {d * 1000:.0f} x {h * 1000:.0f} mm')


def build_passage(col, mats):
    """The hallway: same plaster, ceiling and tiled floor as the room, so it reads as one house."""
    plaster, plaster_back, floor, skirting = mats
    bm = bmesh.new()
    z0, z1 = FLOOR, PTOP
    bm_quad(bm, [(PX0, STUB_Y[1], z0), (PX0, PY0, z0), (PX0, PY0, z1), (PX0, STUB_Y[1], z1)], (1, 0, 0))
    bm_quad(bm, [(PX1, PY1, z0), (PX1, PY0, z0), (PX1, PY0, z1), (PX1, PY1, z1)], (-1, 0, 0))
    bm_quad(bm, [(STUB_X0, PY1, z0), (PX1, PY1, z0), (PX1, PY1, z1), (STUB_X0, PY1, z1)], (0, 1, 0))
    bm_quad(bm, [(STUB_X0, STUB_Y[1], z0), (PX0, STUB_Y[1], z0), (PX0, STUB_Y[1], z1), (STUB_X0, STUB_Y[1], z1)],
            (0, -1, 0))
    bm_quad(bm, [(STUB_X0, PY1, z0), (STUB_X0, STUB_Y[1], z0), (STUB_X0, STUB_Y[1], z1), (STUB_X0, PY1, z1)],
            (1, 0, 0))
    shell = obj_from_bm('Passage_Walls', col, bm, [plaster])
    uv_world(shell, plaster_uv)

    # ceiling: a 50 mm slab with the four downlight cut-outs
    ceil = box_obj('Passage_Ceiling', col, (PX0, PY1, PTOP), (PX1, PY0, PTOP + 0.05), [plaster_back])
    cuts = []
    for i, y in enumerate(DOWN_Y):
        bm = bmesh.new()
        bm_cyl(bm, (DOOR['x'], y, PTOP - 0.02), (DOOR['x'], y, PTOP + 0.07), DOWN_HOLE, 48)
        c = obj_from_bm(f'cut_down{i}', col, bm, [])
        col.objects.unlink(c)
        cuts.append(c)
    try:
        apply_bool(ceil, cuts)
    except Exception as e:  # noqa: BLE001 - fall back to the float solver on odd geometry
        log('exact boolean failed, using float:', e)
        apply_bool(ceil, cuts, 'FLOAT')
    uv_world(ceil, lambda p, co: ((co.x - ROOM['x0']) * PLASTER_U, (co.y - ROOM['y0']) * PLASTER_U))
    bm = bmesh.new()
    bm_quad(bm, [(STUB_X0, PY1, z1), (PX0, PY1, z1), (PX0, STUB_Y[1], z1), (STUB_X0, STUB_Y[1], z1)], (0, 0, -1))
    sc = obj_from_bm('Passage_Ceiling_Stub', col, bm, [plaster_back])
    uv_world(sc, lambda p, co: ((co.x - ROOM['x0']) * PLASTER_U, (co.y - ROOM['y0']) * PLASTER_U))

    # floor slab: the room's tile material works from world position, so the joints run on through the door
    fl = box_obj('Passage_Floor', col, (PX0, PY1, FLOOR - 0.1), (PX1, ROOM['y0'], FLOOR), [floor])
    st = box_obj('Passage_Floor_Stub', col, (STUB_X0, PY1, FLOOR - 0.1), (PX0, STUB_Y[1], FLOOR), [floor])
    for o in (fl, st):
        uv_world(o, metres_uv)

    # skirting round the hallway, butt-jointed (no coplanar faces), stopping at the architrave either side of the door
    dl, dr = DOOR['x'] - DOOR['w'] / 2 - DOOR_ARCH_P, DOOR['x'] + DOOR['w'] / 2 + DOOR_ARCH_P
    skirting_obj('Skirting_Hall', col, skirting, lambda d: [
        ((STUB_X0, PY1), (PX1, PY1 + d)),                        # far wall, across the stub too
        ((PX1 - d, PY1 + d), (PX1, PY0)),                        # right
        ((STUB_X0, PY1 + d), (STUB_X0 + d, STUB_Y[1])),          # stub end
        ((STUB_X0 + d, STUB_Y[1] - d), (PX0, STUB_Y[1])),        # stub north
        ((PX0, STUB_Y[1] - d), (PX0 + d, PY0)),                  # left
        ((PX0 + d, PY0 - d), (dl, PY0)),                         # front, left of the door
        ((dr, PY0 - d), (PX1 - d, PY0))])                        # front, right of the door


def photo_files():
    if not os.path.isdir(PHOTOS):
        return []
    exts = ('.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff')
    return sorted(f for f in glob.glob(os.path.join(PHOTOS, '*')) if f.lower().endswith(exts))


def frame_matrix(side, y):
    """Frame-local axes: X to the viewer's right, Y up, Z out of the wall."""
    n = Vector((1, 0, 0)) if side == 'L' else Vector((-1, 0, 0))
    up = Vector((0, 0, 1))
    xa = up.cross(n)
    wx = PX0 if side == 'L' else PX1
    mtx = Matrix((xa, up, n)).transposed().to_4x4()
    mtx.translation = (wx, y, FRAME_Z)
    return mtx


def build_frames(col, ctrl, m):
    """Six framed prints: black aluminium frame with a rabbet, 45-degree bevel-cut white mount, matte print, clear
    glass with dust, backing board and wall bumpers, and a picture light above each one."""
    files = photo_files()
    default_aspects = [1.5, 1.5, 2 / 3, 1.5, 2 / 3, 1.5]
    for i, (side, y) in enumerate(FRAMES):
        path = files[i] if i < len(files) else None
        if path:
            im = image(path)
            aspect = im.size[0] / max(1, im.size[1])
        else:
            aspect = default_aspects[i]
        long = 0.40
        iw, ih = (long, long / aspect) if aspect >= 1 else (long * aspect, long)
        bs, bt, bb = 0.075, 0.075, 0.085                         # mount borders, bottom-weighted
        mw, mh = iw + 2 * bs, ih + bt + bb
        lip, fw = 0.005, 0.016
        ow, oh = mw - 2 * lip + 2 * fw, mh - 2 * lip + 2 * fw
        oy = (bb - bt) / 2                                       # image centre sits above the mount centre
        root = bpy.data.objects.new(f'Photo_Frame_{i + 1}', None)
        root.empty_display_type, root.empty_display_size = 'PLAIN_AXES', 0.1
        root.matrix_world = frame_matrix(side, y)
        col.objects.link(root)
        root['photo'] = os.path.basename(path) if path else 'placeholder'

        def child(ob):
            ob.parent = root
            ob.matrix_parent_inverse = Matrix.Identity(4)
            return ob

        # frame: L-profile ring = outer block minus the rabbet minus the sight opening
        fr = child(box_obj(f'Frame_{i + 1}', col, (-ow / 2, -oh / 2 + oy, 0.004), (ow / 2, oh / 2 + oy, 0.030),
                           [m['frame']]))
        c1 = box_obj('c1', col, (-mw / 2 - 0.001, -mh / 2 + oy - 0.001, -0.01), (mw / 2 + 0.001, mh / 2 + oy + 0.001,
                                                                                    0.022), [])
        c2 = box_obj('c2', col, (-mw / 2 + lip, -mh / 2 + oy + lip, -0.02), (mw / 2 - lip, mh / 2 + oy - lip, 0.05), [])
        for c in (c1, c2):
            c.matrix_world = root.matrix_world
            col.objects.unlink(c)
        apply_bool(fr, [c1, c2])
        bevel_mod(fr, 0.0012, 2)
        # mount board, window cut at 45 degrees (wider at the front, the white core shows on the bevel)
        mt = child(box_obj(f'Mount_{i + 1}', col, (-mw / 2, -mh / 2 + oy, 0.014), (mw / 2, mh / 2 + oy, 0.0155),
                           [m['mount']]))
        bm = bmesh.new()
        ww, wh = iw - 0.006, ih - 0.006
        vs = bm_box(bm, (-ww / 2, -wh / 2, 0.0135), (ww / 2, wh / 2, 0.0160))
        for v in vs:
            if v.co.z > 0.015:
                v.co.x += math.copysign(0.0025, v.co.x)
                v.co.y += math.copysign(0.0025, v.co.y)
        cw = obj_from_bm('cw', col, bm, [], root.matrix_world)
        col.objects.unlink(cw)
        apply_bool(mt, [cw])
        # print, glass, backing board, bumpers
        bm = bmesh.new()
        f = bm_quad(bm, [(-iw / 2 - 0.004, -ih / 2 - 0.004, 0.0137), (iw / 2 + 0.004, -ih / 2 - 0.004, 0.0137),
                         (iw / 2 + 0.004, ih / 2 + 0.004, 0.0137), (-iw / 2 - 0.004, ih / 2 + 0.004, 0.0137)],
                    (0, 0, 1))
        uvl = bm.loops.layers.uv.new('UVMap')
        for lp in f.loops:
            lp[uvl].uv = ((lp.vert.co.x + iw / 2) / iw, (lp.vert.co.y + ih / 2) / ih)
        child(obj_from_bm(f'Photo_{i + 1}', col, bm, [mat_photo(f'Photo_{i + 1}', path) if path else
                                                      m['photo_placeholder']]))
        bm = bmesh.new()
        gw, gh = mw - 0.002, mh - 0.002
        bm_quad(bm, [(-gw / 2, -gh / 2 + oy, 0.0208), (gw / 2, -gh / 2 + oy, 0.0208), (gw / 2, gh / 2 + oy, 0.0208),
                     (-gw / 2, gh / 2 + oy, 0.0208)], (0, 0, 1))
        child(obj_from_bm(f'Glass_{i + 1}', col, bm, [m['glass']]))
        bm = bmesh.new()
        bm_box(bm, (-mw / 2 + 0.002, -mh / 2 + oy + 0.002, 0.0095), (mw / 2 - 0.002, mh / 2 + oy - 0.002, 0.0132))
        for sx in (-1, 1):
            for sy in (-1, 1):
                p = (sx * (ow / 2 - 0.02), oy + sy * (oh / 2 - 0.02))
                bm_cyl(bm, (p[0], p[1], 0.0), (p[0], p[1], 0.0045), 0.005, 12, 1)
        child(obj_from_bm(f'Backing_{i + 1}', col, bm, [m['backing'], m['bumper']]))
        build_picture_light(col, ctrl, m, root, i, ow, oh / 2 + oy, child)
    log('frames', len(FRAMES), 'photos found', len(files))


def build_picture_light(col, ctrl, m, root, i, ow, ytop, child):
    """Wall-mounted picture light: plate, bent arm, a slim head with a warm LED strip aimed back at the print."""
    hl = max(0.22, min(0.32, ow * 0.55))
    hy, hz = ytop + 0.05, 0.15
    bm = bmesh.new()
    bm_box(bm, (-0.03, ytop + 0.06, 0.0), (0.03, ytop + 0.10, 0.008))
    bm_cyl(bm, (-hl / 2, hy, hz), (hl / 2, hy, hz), 0.014, 28)
    for sx in (-1, 1):
        bm_cyl(bm, (sx * hl / 2, hy, hz), (sx * (hl / 2 + 0.003), hy, hz), 0.0145, 28)
    head = child(obj_from_bm(f'PicLight_{i + 1}', col, bm, [m['frame']]))
    bevel_mod(head, 0.001, 2)
    smooth(head)
    arm = tube(f'PicLight_Arm_{i + 1}', col, fillet([(0, ytop + 0.08, 0.008), (0, ytop + 0.08, 0.10),
                                                      (0, hy + 0.005, hz - 0.004)], 0.03), 0.004, m['frame'])
    child(arm)
    # LED strip on the underside of the head, facing back toward the print
    bm = bmesh.new()
    bm_quad(bm, [(-hl * 0.45, hy - 0.0142, hz - 0.004), (hl * 0.45, hy - 0.0142, hz - 0.004),
                 (hl * 0.45, hy - 0.0142, hz + 0.004), (-hl * 0.45, hy - 0.0142, hz + 0.004)], (0, -1, 0))
    strip = child(obj_from_bm(f'PicLight_LED_{i + 1}', col, bm, [m['led_warm']]))
    strip['emit'] = 1.0
    drive(strip, '["emit"]', ctrl, 'picture_lights', 'm')
    ld = bpy.data.lights.new(f'PicLight_{i + 1}_Spot', 'SPOT')
    ld.color, ld.shadow_soft_size = (1.0, 0.82, 0.64), 0.012
    ld.spot_size, ld.spot_blend = math.radians(110), 0.75
    drive(ld, 'energy', ctrl, 'picture_lights', '1.6*m')
    lo = bpy.data.objects.new(ld.name, ld)
    col.objects.link(lo)
    child(lo)
    lo.location = (0, hy - 0.02, hz - 0.01)
    aim = Vector((0, 0.0, 0.03)) - Vector(lo.location)
    lo.rotation_euler = Vector((0, 0, -1)).rotation_difference(aim).to_euler()


# ---- lights ------------------------------------------------------------------------------------------------------
def lathe_z(bm, prof, seg=64, mat=0, closed=True):
    """Solid of revolution about z: prof is a list of (z, r). closed joins the last ring back to the first."""
    rings = [[bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z))
              for i in range(seg)] for z, r in prof]
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    for a, b in pairs:
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((a[i], a[j], b[j], b[i])).material_index = mat
    if not closed:
        for ring in (rings[0], rings[-1]):
            bm.faces.new(ring).material_index = mat


def build_downlights(col, ctrl, m):
    """Recessed deep-baffle LED downlights (the anti-glare kind found in house hallways): a satin-white trim ring
    3 mm proud of the ceiling, a black ribbed baffle cone and a warm lens deep inside it. Each has a 'lamp_on' prop
    (default 1) so later parts can bring them on one by one; the master is Intro_Lights_Ctrl['downlights']."""
    lens_z = 0.046
    for i, y in enumerate(DOWN_Y):
        bm = bmesh.new()
        # trim ring (closed section): flat face under the ceiling, rounded outer edge, lip turning up into the hole
        lathe_z(bm, [(0.0005, 0.0455), (-0.0015, 0.0455), (-0.0026, 0.0447), (-0.0030, 0.0432),
                     (-0.0030, 0.0342), (-0.0024, 0.0334), (0.0060, 0.0334), (0.0060, 0.0368),
                     (0.0005, 0.0368)], 96, 0)
        # baffle: stepped rings (each a down-facing ledge) narrowing from 33 to 22 mm radius
        ribs, zb, zt, rb, rt = 9, 0.0010, lens_z - 0.001, 0.0330, 0.0222
        prof = []
        for k in range(ribs):
            z_a = zb + (zt - zb) * k / ribs
            z_b = zb + (zt - zb) * (k + 1) / ribs
            r_a = rb + (rt - rb) * k / ribs
            r_b = rb + (rt - rb) * (k + 1) / ribs
            prof += [(z_a, r_a), (z_b - 0.0008, r_b + 0.0004), (z_b, r_b)]
        prof += [(zt + 0.004, rt), (zt + 0.004, DOWN_HOLE - 0.0015), (zb, DOWN_HOLE - 0.0015)]
        lathe_z(bm, prof, 96, 1)
        # lens (warm emitter) closing the top of the baffle, and the driver's can behind it
        lathe_z(bm, [(lens_z, 0.0226), (lens_z, 0.0001), (lens_z + 0.002, 0.0001), (lens_z + 0.002, 0.0226)], 64, 2)
        lathe_z(bm, [(lens_z + 0.002, DOWN_HOLE - 0.0015), (lens_z + 0.002, 0.0001), (0.095, 0.0001),
                     (0.095, DOWN_HOLE - 0.0015)], 32, 1)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        ob = obj_from_bm(f'Downlight_{i + 1}', col, bm, [m['trim_white'], m['baffle_black'], m['lens_warm']],
                         Matrix.Translation((DOOR['x'], y, PTOP)))
        ob.data.shade_smooth()
        ob.data.set_sharp_from_angle(angle=math.radians(35))
        ob['lamp_on'] = 1.0
        ob['emit'] = 1.0
        ob.id_properties_ui('lamp_on').update(min=0.0, max=1.0)
        drive(ob, '["emit"]', ctrl, 'downlights', 'm*l', {'l': (ob, 'lamp_on')})

        ld = bpy.data.lights.new(f'Downlight_{i + 1}_Spot', 'SPOT')
        ld.color, ld.shadow_soft_size = DOWN_COLOR, 0.018
        ld.spot_size, ld.spot_blend = math.radians(DOWN_BEAM), 0.45
        drive(ld, 'energy', ctrl, 'downlights', f'{DOWN_W}*m*l', {'l': (ob, 'lamp_on')})
        lo = bpy.data.objects.new(ld.name, ld)
        col.objects.link(lo)
        lo.location = (DOOR['x'], y, PTOP + lens_z - 0.012)   # inside the baffle: the cone is cut by the baffle's edge
        lo.visible_camera = False                             # the lens is what the camera sees
        lo.parent = ob
        lo.matrix_parent_inverse = ob.matrix_world.inverted()
    log('downlights', len(DOWN_Y), f'{DOWN_W} W, beam {DOWN_BEAM} deg')


def build_footlights(col, ctrl, m):
    """Wedge step lights low on the right wall: a graphite face plate with an eyelid hood; the LED under the hood
    washes the floor and the bottom of the wall."""
    for i, y in enumerate(FOOT_Y):
        bm = bmesh.new()
        z = FOOT_Z
        bm_box(bm, (PX1 - 0.008, y - 0.060, z - 0.0375), (PX1 + 0.002, y + 0.060, z + 0.0375), 0)
        # eyelid: a wedge whose top slopes back into the plate
        vs = bm_box(bm, (PX1 - 0.026, y - 0.050, z - 0.005), (PX1 - 0.0075, y + 0.050, z + 0.012), 0)
        for v in vs:
            if v.co.z > z and v.co.x < PX1 - 0.02:
                v.co.z = z + 0.001
        plate = obj_from_bm(f'Footlight_{i + 1}', col, bm, [m['graphite']])
        bevel_mod(plate, 0.0018, 2)
        bm = bmesh.new()
        bm_quad(bm, [(PX1 - 0.024, y - 0.045, z - 0.0052), (PX1 - 0.010, y - 0.045, z - 0.0052),
                     (PX1 - 0.010, y + 0.045, z - 0.0052), (PX1 - 0.024, y + 0.045, z - 0.0052)], (0, 0, -1))
        led = obj_from_bm(f'Footlight_LED_{i + 1}', col, bm, [m['led_warm']])
        led['emit'] = 1.0
        drive(led, '["emit"]', ctrl, 'footlights', 'm')
        ld = bpy.data.lights.new(f'Footlight_{i + 1}_Area', 'AREA')
        ld.shape, ld.size, ld.size_y = 'RECTANGLE', 0.014, 0.090
        ld.color = DOWN_COLOR
        drive(ld, 'energy', ctrl, 'footlights', f'{FOOT_W}*m')
        lo = bpy.data.objects.new(ld.name, ld)
        lo.location = (PX1 - 0.017, y, z - 0.0065)            # area lights face -z: straight down
        lo.visible_camera = False
        col.objects.link(lo)
    log('footlights', len(FOOT_Y), f'{FOOT_W} W')


# ---- props -------------------------------------------------------------------------------------------------------
def build_switch(col, m):
    """Two-gang rocker light switch on the right wall by the door (86 x 86 mm plate, rockers tilted 'on')."""
    y, z = SWITCH
    bm = bmesh.new()
    bm_box(bm, (PX1 - 0.009, y - 0.043, z - 0.043), (PX1 + 0.001, y + 0.043, z + 0.043))
    plate = obj_from_bm('Switch_Plate', col, bm, [m['switch']])
    bevel_mod(plate, 0.003, 3)
    bm = bmesh.new()
    for sy in (-1, 1):
        vs = bm_box(bm, (PX1 - 0.0115, y + sy * 0.017 - 0.0145, z - 0.030), (PX1 - 0.0085, y + sy * 0.017 + 0.0145,
                                                                             z + 0.030))
        for v in vs:                                           # top edge 2 mm proud, bottom flush: switched on
            if v.co.x < PX1 - 0.01:
                v.co.x += 0.002 * (0.5 - (v.co.z - z) / 0.06)
    rk = obj_from_bm('Switch_Rockers', col, bm, [m['switch']])
    bevel_mod(rk, 0.0014, 3)


def build_doormat(col, m):
    w, d, t = MAT_SIZE
    bm = bmesh.new()
    bm_box(bm, (-w / 2, -d / 2, -t / 2), (w / 2, d / 2, t / 2))
    ob = obj_from_bm('Doormat', col, bm, [mat_coir('Coir_Doormat', MAT_SIZE)],
                     Matrix.Translation((DOOR['x'], PY0 - 0.04 - d / 2, FLOOR + t / 2)))
    bevel_mod(ob, 0.004, 3)


def build_materials():
    m = {}
    m['frame'] = mat_powder('Powder_Black')
    m['mount'] = mat_mount('Mount_Board')
    m['glass'] = mat_flat_glass('Glass_Picture')
    m['backing'] = mat_simple('Backing_Board', (0.10, 0.075, 0.05), 0.85)
    m['bumper'] = mat_simple('Bumper_Clear', (0.5, 0.5, 0.48), 0.3)
    m['photo_placeholder'] = mat_photo('Photo_Placeholder', None)
    m['led_warm'] = mat_emit_attr('LED_Warm', (1.0, 0.82, 0.64), 12.0)
    m['lens_warm'] = mat_emit_attr('Downlight_Lens', DOWN_COLOR, 40.0)
    m['trim_white'] = mat_simple('Downlight_Trim_White', (0.80, 0.80, 0.78), 0.35, noise_rough=0.04, noise_scale=600)
    m['baffle_black'] = mat_simple('Downlight_Baffle_Black', (0.02, 0.02, 0.02), 0.5)
    m['graphite'] = mat_simple('Footlight_Graphite', (0.06, 0.06, 0.065), 0.4, 0.6, noise_rough=0.05,
                               noise_scale=500)
    m['switch'] = mat_simple('Switch_White_Plastic', (0.82, 0.81, 0.78), 0.3, noise_rough=0.03, noise_scale=800)
    return m


def main():
    if not bpy.data.filepath.lower().endswith('intro.blend'):
        raise SystemExit('open assets-src/blender/intro/intro.blend first')
    clear_owned()
    cols = {n: bpy.data.collections[n] for n in OWNED}
    ctrl = bpy.data.objects.new('Intro_Lights_Ctrl', None)
    ctrl.empty_display_size = 0.2
    ctrl.location = (DOOR['x'], PY0 - 0.5, PTOP + 0.3)
    for k in ('downlights', 'footlights', 'picture_lights'):
        ctrl[k] = 1.0  # later parts animate these
        ctrl.id_properties_ui(k).update(min=0.0, max=1.0, soft_min=0.0, soft_max=1.0)
    cols['Lights_Intro'].objects.link(ctrl)

    m = build_materials()
    plaster, plaster_back = linked_material('Room_Wall_Left'), linked_material('Room_Wall_Back')
    skirting, floor = linked_material('Skirting_Paint'), linked_material(FLOOR_MAT)
    build_room(cols['Room_Extension'], (plaster, plaster_back, skirting))
    build_passage(cols['Passage'], (plaster, plaster_back, floor, skirting))
    build_downlights(cols['Lights_Intro'], ctrl, m)
    build_footlights(cols['Lights_Intro'], ctrl, m)
    build_frames(cols['Photos'], ctrl, m)
    build_switch(cols['Props'], m)
    build_doormat(cols['Props'], m)

    bpy.ops.file.make_paths_relative()
    missing = [i.filepath for i in bpy.data.images if i.source == 'FILE' and not i.library and
               not os.path.exists(bpy.path.abspath(i.filepath))]
    if missing:
        log('MISSING images:', missing)
    bpy.ops.wm.save_mainfile(compress=True)
    n = sum(len(cols[c].all_objects) for c in cols)
    log(f'saved {bpy.data.filepath} ({n} objects in part-01 collections)')


if __name__ == '__main__':  # part 02 imports this file for its helpers
    main()
