"""Room upgrade (2026-12): an oak slat wall behind the desk and a floating oak shelf, built into workbench.blend.

  blender.exe -b assets-src/blender/workbench/workbench.blend --python scripts/assets/room-walls.py

Run `py scripts/assets/room-art.py` first (it draws the framed print). Idempotent: empties and rebuilds its own
collections (Room_Slats, Room_Shelf, both children of Room so the intro's link of Room picks them up) and its own
lights in Lights_Dark (LED_Cove, LED_Shelf, Picture_Light, LED_Wash), then saves (headless runs only).

World metres: x along the desk, y toward the wall (+), z up, desk top at z = 0. The slats' front faces stay on the
old wall plane (y = 0.325), so the wall socket, the chargers and the cables behind the desk do not move; the
plaster wall moves back behind the felt (y = 0.346).

  A  Slat wall: 27 x 12 mm oak slats at a 40 mm pitch on 9 mm black acoustic felt, floor to ceiling, from the left
     corner to x = 2.40. A hidden warm LED strip in an aluminium cove profile at the top washes down the slats.
  C  Side wall: oak diamonds scattered over the plaster, never touching. They sit on a hidden 45-degree lattice
     (so the scatter reads as designed, not random), with cells left empty and four sizes. Each piece floats 10 mm
     off the wall on a hidden black cleat; most are low four-faceted pyramids whose grain turns with each facet,
     so every facet takes the light differently, a few are flat. Natural oak with some smoked ones. They keep
     clear of the shelf and books in the corner, the skirting and the ceiling.
  B  Floating oak shelf (38 mm, 0.2 m deep) from the left corner to x = 0.26, 0.37 m above the desk, with an LED
     profile underneath. On it: three hardcover books against the left wall, a snake plant in a stoneware pot,
     a framed print leaning on the slats under a picture light, and a small two-way speaker.
No brand marks (project rule); book titles are generic and use Blender's bundled font."""
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEX = os.path.join(ROOT, "assets-src", "textures")
random.seed(26)

SLAT_FRONT = 0.325          # slat front faces (the old wall plane)
SLAT_D = 0.012              # slat depth
FELT_D = 0.009              # felt backing
FELT_FRONT = SLAT_FRONT + SLAT_D
WALL_Y = FELT_FRONT + FELT_D  # 0.346: the plaster wall, behind the panel
X0, X1 = -0.72, 2.40        # panel extent (left corner .. beyond every camera stop)
Z0, Z1 = -0.75, 2.45        # floor .. ceiling
PITCH, SLAT_W = 0.040, 0.027
SIDE_X = -0.72                                    # the side wall's plaster plane
SIDE_Y0 = -3.5                                    # far end of the side wall

SHELF_X0, SHELF_X1 = -0.718, 0.26
SHELF_Y0 = SLAT_FRONT - 0.20
SHELF_Z0, SHELF_T = 0.372, 0.038
SHELF_TOP = SHELF_Z0 + SHELF_T  # 0.41
SINK = 0.0003                   # objects rest with a slight sink into what carries them


def log(*a):
    print("ROOM|", *a, flush=True)


# ---------------------------------------------------------------- collections + clean
room = bpy.data.collections["Room"]
lights_dark = bpy.data.collections["Lights_Dark"]
OWNED = ["Room_Slats", "Room_Shelf", "Room_Diamonds"]
LIGHTS = ["LED_Cove", "LED_Shelf", "Picture_Light", "LED_Wash"]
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
old = bpy.data.collections.get("Room_Stone")       # the rejected stone panels (2026-12-11)
if old:
    for o in list(old.all_objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.collections.remove(old)
for n in ("Stone_Panel", "Stone_Joint"):
    if bpy.data.materials.get(n):
        bpy.data.materials.remove(bpy.data.materials[n])
for n in LIGHTS:
    o = bpy.data.objects.get(n)
    if o:
        bpy.data.objects.remove(o, do_unlink=True)
for coll in (bpy.data.meshes, bpy.data.curves, bpy.data.lights):
    for d in [d for d in coll if d.users == 0]:
        coll.remove(d)


# ---------------------------------------------------------------- materials
def kelvin(k):
    t = k / 100.0
    r = 1.0 if t <= 66 else max(0, min(1, 1.292936 * ((t - 60) ** -0.1332047592)))
    g = max(0, min(1, (0.39008157 * math.log(t) - 0.63184144))) if t <= 66 else max(0, min(1, 1.129890 * ((t - 60) ** -0.0755148492)))
    b = 1.0 if t >= 66 else (0 if t <= 19 else max(0, min(1, 0.543206789 * math.log(t - 10) - 1.19625408)))
    return (r ** 2.2, g ** 2.2, b ** 2.2)


def material(name, rgb=(0.5, 0.5, 0.5), rough=0.5, metal=0.0):
    """A fresh Principled material (node tree rebuilt every run). Returns (mat, nodes, links, bsdf)."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (400, 0)
    b = nt.nodes.new("ShaderNodeBsdfPrincipled"); b.location = (100, 0)
    nt.links.new(b.outputs[0], out.inputs[0])
    b.inputs["Base Color"].default_value = (*rgb, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    m.diffuse_color = (*rgb, 1.0)
    return m, nt.nodes, nt.links, b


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


def noise_bump(nodes, links, b, scale, strength, distance=0.0005, vector=None):
    n = nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = 6
    if vector is not None:
        links.new(vector, n.inputs["Vector"])
    bp = nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = strength; bp.inputs["Distance"].default_value = distance
    links.new(n.outputs["Fac"], bp.inputs["Height"])
    links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return n, bp


def oak(name, value, sat=0.85, tone_attr=None, rough=(0.42, 0.72), normal=0.6, coat=0.0):
    """Oak veneer from the desk's texture set. `tone_attr`: a colour attribute (0..1) that shifts each part's
    tone a little, so neighbouring slats are not cut from the same board."""
    m, N, L, b = material(name, rough=0.55)
    uv = N.new("ShaderNodeUVMap"); uv.uv_map = "UVMap"
    d = N.new("ShaderNodeTexImage"); d.image = image("oak_veneer_01/oak_veneer_01_diff_2k.jpg")
    r = N.new("ShaderNodeTexImage"); r.image = image("oak_veneer_01/oak_veneer_01_rough_2k.jpg", True)
    n = N.new("ShaderNodeTexImage"); n.image = image("oak_veneer_01/oak_veneer_01_nor_gl_2k.jpg", True)
    for t in (d, r, n):
        L.new(uv.outputs["UV"], t.inputs["Vector"])
    hs = N.new("ShaderNodeHueSaturation")
    hs.inputs["Hue"].default_value = 0.5; hs.inputs["Saturation"].default_value = sat; hs.inputs["Value"].default_value = value
    L.new(d.outputs["Color"], hs.inputs["Color"])
    if tone_attr:
        at = N.new("ShaderNodeAttribute"); at.attribute_name = tone_attr
        mr = N.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value = value * 0.86; mr.inputs["To Max"].default_value = value * 1.14
        L.new(at.outputs["Fac"], mr.inputs["Value"]); L.new(mr.outputs["Result"], hs.inputs["Value"])
        sep = N.new("ShaderNodeSeparateColor"); L.new(at.outputs["Color"], sep.inputs["Color"])
        mh = N.new("ShaderNodeMapRange"); mh.inputs["To Min"].default_value = 0.49; mh.inputs["To Max"].default_value = 0.512
        L.new(sep.outputs["Green"], mh.inputs["Value"]); L.new(mh.outputs["Result"], hs.inputs["Hue"])
    L.new(hs.outputs["Color"], b.inputs["Base Color"])
    rr = N.new("ShaderNodeMapRange"); rr.inputs["To Min"].default_value = rough[0]; rr.inputs["To Max"].default_value = rough[1]
    L.new(r.outputs["Color"], rr.inputs["Value"]); L.new(rr.outputs["Result"], b.inputs["Roughness"])
    nm = N.new("ShaderNodeNormalMap"); nm.uv_map = "UVMap"; nm.inputs["Strength"].default_value = normal
    L.new(n.outputs["Color"], nm.inputs["Color"]); L.new(nm.outputs["Normal"], b.inputs["Normal"])
    if coat:
        b.inputs["Coat Weight"].default_value = coat; b.inputs["Coat Roughness"].default_value = 0.35
    m.diffuse_color = (0.18 * value, 0.11 * value, 0.06 * value, 1)
    return m


M_SLAT = oak("Slat_Oak", 0.56, sat=0.82, tone_attr="SlatTone", normal=0.7)
M_SHELF = oak("Shelf_Oak", 0.60, sat=0.82, normal=0.6, coat=0.15)
M_FRAME = oak("Frame_Black_Oak", 0.075, sat=0.25, rough=(0.38, 0.6), normal=0.9)

M_DIAMOND = oak("Diamond_Oak", 0.58, sat=0.82, tone_attr="DiamondTone", normal=0.7, coat=0.08)
M_DIAMOND_SMOKED = oak("Diamond_Smoked_Oak", 0.17, sat=0.55, tone_attr="DiamondTone", rough=(0.40, 0.66), normal=0.8)

M_FELT, N_, L_, b_ = material("Felt_Black", (0.011, 0.011, 0.012), 0.93)
b_.inputs["Sheen Weight"].default_value = 0.5; b_.inputs["Sheen Roughness"].default_value = 0.6
noise_bump(N_, L_, b_, 1400, 0.25)

M_ALU, *_ = material("LED_Profile_Alu", (0.78, 0.78, 0.79), 0.32, 1.0)
M_LED, N_, L_, b_ = material("LED_Diffuser", (0.92, 0.9, 0.86), 0.4)
b_.inputs["Emission Color"].default_value = (*kelvin(2700), 1); b_.inputs["Emission Strength"].default_value = 4.0
M_PL_LED, N_, L_, b_ = material("PictureLight_Diffuser", (0.92, 0.9, 0.86), 0.4)
b_.inputs["Emission Color"].default_value = (*kelvin(2900), 1); b_.inputs["Emission Strength"].default_value = 3.0
M_PL, N_, L_, b_ = material("PictureLight_Black", (0.016, 0.016, 0.017), 0.42, 0.35)
noise_bump(N_, L_, b_, 900, 0.05)  # fine powder-coat orange peel

M_MAT, N_, L_, b_ = material("Art_Mat", (0.80, 0.79, 0.75), 0.9)
noise_bump(N_, L_, b_, 1800, 0.08)
M_ART, N_, L_, b_ = material("Art_Paper", (0.8, 0.78, 0.72), 0.82)
uv_ = N_.new("ShaderNodeUVMap"); uv_.uv_map = "UVMap"
tx_ = N_.new("ShaderNodeTexImage"); tx_.image = image("room_art.png"); L_.new(uv_.outputs["UV"], tx_.inputs["Vector"])
L_.new(tx_.outputs["Color"], b_.inputs["Base Color"])
M_BACKING, *_ = material("Art_Backing", (0.16, 0.10, 0.055), 0.85)

M_PAGES, N_, L_, b_ = material("Book_Pages", (0.70, 0.65, 0.54), 0.85)
tc_ = N_.new("ShaderNodeTexCoord")
wv_ = N_.new("ShaderNodeTexWave"); wv_.wave_type = "BANDS"; wv_.bands_direction = "X"
wv_.inputs["Scale"].default_value = 900; wv_.inputs["Distortion"].default_value = 2.0; wv_.inputs["Detail"].default_value = 2
L_.new(tc_.outputs["Object"], wv_.inputs["Vector"])
bp_ = N_.new("ShaderNodeBump"); bp_.inputs["Strength"].default_value = 0.25; bp_.inputs["Distance"].default_value = 0.0002
L_.new(wv_.outputs["Fac"], bp_.inputs["Height"]); L_.new(bp_.outputs["Normal"], b_.inputs["Normal"])
BOOK_CLOTH = {}
for key, rgb in {"charcoal": (0.030, 0.032, 0.035), "oat": (0.50, 0.45, 0.37), "sage": (0.13, 0.16, 0.12),
                 "navy": (0.025, 0.04, 0.075)}.items():
    m, N_, L_, b_ = material(f"Book_Cloth_{key}", rgb, 0.82)
    noise_bump(N_, L_, b_, 2200, 0.18)
    BOOK_CLOTH[key] = m
M_INK_LIGHT, *_ = material("Book_Ink_Light", (0.74, 0.71, 0.64), 0.45)
M_INK_DARK, *_ = material("Book_Ink_Dark", (0.03, 0.03, 0.03), 0.5)

M_POT, N_, L_, b_ = material("Pot_Stoneware", (0.72, 0.70, 0.66), 0.86)
vo_ = N_.new("ShaderNodeTexVoronoi"); vo_.inputs["Scale"].default_value = 260
cr_ = N_.new("ShaderNodeValToRGB"); cr_.color_ramp.interpolation = "CONSTANT"
cr_.color_ramp.elements[0].position = 0.0; cr_.color_ramp.elements[0].color = (0.22, 0.20, 0.18, 1)
cr_.color_ramp.elements[1].position = 0.06; cr_.color_ramp.elements[1].color = (0.72, 0.70, 0.66, 1)
L_.new(vo_.outputs["Distance"], cr_.inputs["Fac"]); L_.new(cr_.outputs["Color"], b_.inputs["Base Color"])
noise_bump(N_, L_, b_, 300, 0.12)
M_SOIL, N_, L_, b_ = material("Pot_Soil", (0.028, 0.022, 0.017), 0.96)
noise_bump(N_, L_, b_, 400, 0.6, 0.001)
M_PEBBLE, N_, L_, b_ = material("Pot_Pebble", (0.36, 0.35, 0.33), 0.7)
noise_bump(N_, L_, b_, 900, 0.2)

M_LEAF, N_, L_, b_ = material("Snake_Leaf", (0.03, 0.07, 0.03), 0.42)
uvl_ = N_.new("ShaderNodeUVMap"); uvl_.uv_map = "UVMap"
wl_ = N_.new("ShaderNodeTexWave"); wl_.wave_type = "BANDS"; wl_.bands_direction = "Y"
wl_.inputs["Scale"].default_value = 2.2; wl_.inputs["Distortion"].default_value = 7.0; wl_.inputs["Detail"].default_value = 3
L_.new(uvl_.outputs["UV"], wl_.inputs["Vector"])
lr_ = N_.new("ShaderNodeValToRGB")
lr_.color_ramp.elements[0].position = 0.35; lr_.color_ramp.elements[0].color = (0.018, 0.045, 0.02, 1)
lr_.color_ramp.elements[1].position = 0.75; lr_.color_ramp.elements[1].color = (0.075, 0.13, 0.065, 1)
L_.new(wl_.outputs["Fac"], lr_.inputs["Fac"])
sx_ = N_.new("ShaderNodeSeparateXYZ"); L_.new(uvl_.outputs["UV"], sx_.inputs["Vector"])
e1_ = N_.new("ShaderNodeMath"); e1_.operation = "SUBTRACT"; e1_.inputs[1].default_value = 0.5
e2_ = N_.new("ShaderNodeMath"); e2_.operation = "ABSOLUTE"
e3_ = N_.new("ShaderNodeMapRange"); e3_.inputs["From Min"].default_value = 0.40; e3_.inputs["From Max"].default_value = 0.48
L_.new(sx_.outputs["X"], e1_.inputs[0]); L_.new(e1_.outputs[0], e2_.inputs[0]); L_.new(e2_.outputs[0], e3_.inputs["Value"])
mx_ = N_.new("ShaderNodeMix"); mx_.data_type = "RGBA"; mx_.inputs["B"].default_value = (0.21, 0.23, 0.07, 1)
L_.new(e3_.outputs["Result"], mx_.inputs["Factor"]); L_.new(lr_.outputs["Color"], mx_.inputs["A"])
L_.new(mx_.outputs["Result"], b_.inputs["Base Color"])
b_.inputs["Coat Weight"].default_value = 0.25; b_.inputs["Coat Roughness"].default_value = 0.3

M_SPK, N_, L_, b_ = material("Speaker_Cabinet", (0.02, 0.02, 0.021), 0.62)
noise_bump(N_, L_, b_, 700, 0.06)
M_CONE, N_, L_, b_ = material("Speaker_Cone", (0.028, 0.028, 0.03), 0.88)
noise_bump(N_, L_, b_, 1500, 0.2)
M_SURROUND, *_ = material("Speaker_Surround", (0.012, 0.012, 0.013), 0.7)
M_TRIM, *_ = material("Speaker_Trim", (0.05, 0.05, 0.055), 0.35, 0.7)
M_DOME, *_ = material("Speaker_Dome", (0.045, 0.045, 0.048), 0.55)
M_SCREW, *_ = material("Speaker_Screw", (0.08, 0.08, 0.085), 0.3, 1.0)
M_FOOT, *_ = material("Speaker_Foot", (0.01, 0.01, 0.01), 0.8)


# ---------------------------------------------------------------- mesh helpers
def to_object(name, bm, col, mats, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(m)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    o = bpy.data.objects.new(name, me)
    col.objects.link(o)
    return o


def box_uv(bm, size=1.0, grain="x"):
    """Box-projected UVs in metres/size; the texture's grain (its v axis) runs along `grain`."""
    uvl = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    g = "xyz".index(grain)
    for f in bm.faces:
        ax = max(range(3), key=lambda i: abs(f.normal[i]))
        other = [i for i in range(3) if i != ax and i != g]
        for l in f.loops:
            co = l.vert.co
            if ax == g:  # end faces: grain runs across the remaining two axes' second one
                a, c = [i for i in range(3) if i != ax]
                l[uvl].uv = (co[a] / size, co[c] / size)
            else:
                l[uvl].uv = (co[other[0]] / size, co[g] / size)
    return uvl


def rounded_box(name, col, dims, center, radius, mats, segments=3, grain="x", uv_size=1.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * dims[0], v.co.y * dims[1], v.co.z * dims[2]))
    if radius > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=radius, segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True)
    for v in bm.verts:
        v.co += Vector(center)
    bm.normal_update()
    box_uv(bm, uv_size, grain)
    return to_object(name, bm, col, mats, smooth=radius > 0)


def lathe(bm, prof, n, frame, mat_idx=None):
    """Revolve a profile of (r, d) points around `frame`'s axis. frame = (origin, axis, u, v) world vectors;
    a point is origin + axis*d + (u cos t + v sin t)*r. r = 0 points collapse to one vertex."""
    o, ax, u, v = frame
    rings = []
    for (r, d) in prof:
        if r < 1e-7:
            rings.append([bm.verts.new(o + ax * d)])
        else:
            rings.append([bm.verts.new(o + ax * d + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r) for k in range(n)])
    faces = []
    for i in range(len(rings) - 1):
        A, B = rings[i], rings[i + 1]
        for k in range(n):
            k1 = (k + 1) % n
            if len(A) == 1 and len(B) == 1:
                continue
            if len(A) == 1:
                vs = [A[0], B[k1], B[k]]
            elif len(B) == 1:
                vs = [A[k], A[k1], B[0]]
            else:
                vs = [A[k], A[k1], B[k1], B[k]]
            try:
                f = bm.faces.new(vs)
            except ValueError:
                continue
            if mat_idx:
                f.material_index = mat_idx[i]
            faces.append(f)
    return faces


def finish_normals(bm, outward_from=None):
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))


# ================================================================= A: room shell
def edit_room():
    wb = bpy.data.objects["Wall_Back"]
    # move in world space whatever the object transform is
    def set_world_y(o, pred, y):
        mw, inv = o.matrix_world, o.matrix_world.inverted()
        for v in o.data.vertices:
            w = mw @ v.co
            if pred(w):
                w.y = y
                v.co = inv @ w
        o.data.update()
    set_world_y(wb, lambda w: True, WALL_Y)
    for n in ("Wall_Left", "Floor"):
        set_world_y(bpy.data.objects[n], lambda w: w.y > 0.30, WALL_Y)
    # side wall stays on its plane (undoes the stone panels' move; a no-op on an untouched file)
    def set_world_x(o, pred, x):
        mw, inv = o.matrix_world, o.matrix_world.inverted()
        for v in o.data.vertices:
            w = mw @ v.co
            if pred(w):
                w.x = x
                v.co = inv @ w
        o.data.update()
    set_world_x(bpy.data.objects["Wall_Left"], lambda w: True, SIDE_X)
    for n in ("Floor", "Wall_Back"):
        set_world_x(bpy.data.objects[n], lambda w: w.x < -0.70, SIDE_X)
    # the skirting's back-wall run is now behind the slats: drop that island (the left-wall run stays)
    sk = bpy.data.objects["Skirting"]
    bm = bmesh.new(); bm.from_mesh(sk.data)
    mw = sk.matrix_world
    seen, islands = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        stack, isl = [v], []
        seen.add(v)
        while stack:
            a = stack.pop(); isl.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in seen:
                    seen.add(b); stack.append(b)
        islands.append(isl)
    dropped = 0
    for isl in islands:
        ws = [mw @ v.co for v in isl]
        if max(w.x for w in ws) - min(w.x for w in ws) > 1.0 and min(w.y for w in ws) > 0.25:
            bmesh.ops.delete(bm, geom=isl, context="VERTS"); dropped += 1
    bm.to_mesh(sk.data); bm.free()
    sk.hide_render = False
    sk.hide_set(False)
    log("room: wall back ->", WALL_Y, "| side wall ->", SIDE_X, "| skirting islands dropped", dropped)


def build_slats(col):
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    tone = bm.loops.layers.float_color.new("SlatTone")
    r, seg = 0.0015, 3
    # cross-section (x across, y depth): back-left .. front (rounded corners) .. back-right; the back stays open (glued)
    prof = [(0.0, FELT_FRONT), (0.0, SLAT_FRONT + r)]
    for k in range(1, seg):
        a = math.pi / 2 * k / seg
        prof.append((r - r * math.cos(a), SLAT_FRONT + r - r * math.sin(a)))
    prof.append((r, SLAT_FRONT))
    prof.append((SLAT_W - r, SLAT_FRONT))
    for k in range(1, seg):
        a = math.pi / 2 * k / seg
        prof.append((SLAT_W - r + r * math.sin(a), SLAT_FRONT + r - r * math.cos(a)))
    prof.append((SLAT_W, SLAT_FRONT + r))
    prof.append((SLAT_W, FELT_FRONT))
    arc = [0.0]
    for i in range(1, len(prof)):
        arc.append(arc[-1] + math.dist(prof[i], prof[i - 1]))
    x = X0 + (PITCH - SLAT_W) / 2
    n = 0
    while x + SLAT_W <= X1 + 1e-6:
        uo, vo = random.random(), random.random()
        t = (random.random(), random.random(), 0.0, 1.0)
        bot = [bm.verts.new((x + px, py, Z0)) for px, py in prof]
        top = [bm.verts.new((x + px, py, Z1)) for px, py in prof]
        for i in range(len(prof) - 1):
            f = bm.faces.new((bot[i], bot[i + 1], top[i + 1], top[i]))
            for l in f.loops:
                j = i if l.vert in (bot[i], top[i]) else i + 1
                l[uvl].uv = (uo + arc[j] * 1.0, vo + l.vert.co.z * 1.0)  # 1 texture tile = 1 m; grain along the slat
                l[tone] = t
        x += PITCH; n += 1
    finish_normals(bm)
    o = to_object("Slat_Wall_Slats", bm, col, [M_SLAT], smooth=False)
    # smooth only the rounded corners: mark the flat faces' borders sharp via auto smooth by angle
    for p in o.data.polygons:
        p.use_smooth = True
    try:
        o.data.set_sharp_from_angle(angle=math.radians(35))
    except AttributeError:
        pass
    log("slats", n, "x", X0, "..", round(x - PITCH + SLAT_W, 4))
    last_x = x - PITCH + SLAT_W
    # felt backing: the face that shows between the slats, plus its right-hand end
    bm = bmesh.new()
    fx1 = last_x + (PITCH - SLAT_W) / 2
    a = [bm.verts.new(c) for c in ((X0, FELT_FRONT, Z0), (fx1, FELT_FRONT, Z0), (fx1, FELT_FRONT, Z1), (X0, FELT_FRONT, Z1))]
    bm.faces.new(a)
    b = [bm.verts.new(c) for c in ((fx1, FELT_FRONT, Z0), (fx1, WALL_Y, Z0), (fx1, WALL_Y, Z1), (fx1, FELT_FRONT, Z1))]
    bm.faces.new(b)
    finish_normals(bm)
    for f in bm.faces:  # face the room (-y) and the open right side (+x)
        c = f.calc_center_median()
        want = Vector((0, -1, 0)) if abs(c.y - FELT_FRONT) < 1e-6 else Vector((1, 0, 0))
        if f.normal.dot(want) < 0:
            f.normal_flip()
    box_uv(bm, 1.0, "z")
    to_object("Slat_Wall_Felt", bm, col, [M_FELT])
    return last_x


def build_cove(col, x1):
    """Aluminium cove profile along the top of the panel (front lip hides the strip) + its diffuser."""
    bm = bmesh.new()
    y0, y1, zt, lip, th = SLAT_FRONT - 0.026, SLAT_FRONT - 0.0005, Z1, 0.024, 0.0015
    sec = [(y1, zt), (y0, zt), (y0, zt - lip), (y0 + th, zt - lip), (y0 + th, zt - th), (y1, zt - th)]
    a = [bm.verts.new((X0, y, z)) for y, z in sec]
    b = [bm.verts.new((x1, y, z)) for y, z in sec]
    for i in range(len(sec)):
        j = (i + 1) % len(sec)
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(a))); bm.faces.new(b)
    d = [bm.verts.new(c) for c in ((X0, y0 + 0.006, zt - 0.010), (x1, y0 + 0.006, zt - 0.010), (x1, y1 - 0.002, zt - 0.010), (X0, y1 - 0.002, zt - 0.010))]
    f = bm.faces.new(d); f.material_index = 1
    finish_normals(bm)
    box_uv(bm, 1.0, "x")
    to_object("Slat_Wall_Cove", bm, col, [M_ALU, M_LED])


def build_side_cove(col):
    """The same cove profile along the top of the side wall, butting the back cove's lip at the corner, so the warm
    line wraps the corner. Its strip (LED_Wash) grazes down the limewash: the grazing light brings out the trowel
    movement and throws soft shadows under the oak diamonds. Returns the profile's y extent."""
    bm = bmesh.new()
    x1, x0, zt, lip, th = SIDE_X + 0.0005, SIDE_X + 0.026, Z1, 0.024, 0.0015
    ya, yb = SIDE_Y0, SLAT_FRONT - 0.026
    sec = [(x1, zt), (x0, zt), (x0, zt - lip), (x0 - th, zt - lip), (x0 - th, zt - th), (x1, zt - th)]
    a = [bm.verts.new((x, ya, z)) for x, z in sec]
    b = [bm.verts.new((x, yb, z)) for x, z in sec]
    for i in range(len(sec)):
        j = (i + 1) % len(sec)
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(a))); bm.faces.new(b)
    d = [bm.verts.new(c) for c in ((x0 - 0.006, ya, zt - 0.010), (x0 - 0.006, yb, zt - 0.010), (x1 + 0.002, yb, zt - 0.010), (x1 + 0.002, ya, zt - 0.010))]
    f = bm.faces.new(d); f.material_index = 1
    finish_normals(bm)
    box_uv(bm, 1.0, "y")
    to_object("Side_Wall_Cove", bm, col, [M_ALU, M_LED])
    return ya, yb


# ================================================================= C: side wall
DIA_P = 0.46                       # lattice: centres P apart along a row, rows P/2 apart, alternate rows offset P/2
DIA_R = (0.095, 0.125, 0.155, 0.185)  # half-diagonals (0.19 .. 0.37 m tip to tip)
DIA_GAP = 0.12                     # L1 gap between neighbours (about 85 mm between facing edges)
DIA_STANDOFF, DIA_EDGE = 0.010, 0.016
KEEP_OUT = [(0.05, 0.40, 0.30, 0.84)]  # y0, y1, z0, z1: the shelf, books and plant in the corner


BAND = ((0.05, -0.25), (-3.3, 2.05))  # the cluster's spine (y, z): rises from low by the corner to high at the far end


def diamond_layout():
    """Lattice cells filled along a diagonal band: big pieces on its spine, smaller and sparser ones away from it,
    so the scatter dissolves into the plaster instead of covering the wall like a pattern."""
    rng = random.Random(11)
    (ay, az), (by, bz) = BAND
    ly, lz = by - ay, bz - az
    ln = math.hypot(ly, lz)
    cells = []
    for j in range(-12, 13):
        z = 1.00 + j * DIA_P / 2
        off = (j % 2) * DIA_P / 2
        for i in range(-10, 2):
            y = 0.02 + off + i * DIA_P
            d = abs((y - ay) * lz - (z - az) * ly) / ln
            cells.append((d, y, z))
    cells.sort(key=lambda c: c[0] + rng.random() * 0.15)  # the spine first, so it gets the big pieces
    placed = []
    for (d, y, z) in cells:
        if rng.random() > 0.04 + 0.90 * math.exp(-(d / 0.62) ** 2):
            continue
        sizes = list(DIA_R[::-1]) if d < 0.28 else list(DIA_R[2::-1]) if d < 0.6 else [DIA_R[1], DIA_R[0]]
        if d > 0.28 and rng.random() < 0.5:
            sizes = sizes[1:] + sizes[:1]
        for r in sizes:
            if y + r > 0.27 or y - r < SIDE_Y0 + 0.15 or z - r < Z0 + 0.20 or z + r > Z1 - 0.14:
                continue
            if any(y + r > a and y - r < b and z + r > c and z - r < e for a, b, c, e in KEEP_OUT):
                continue
            if any(abs(y - py) + abs(z - pz) - r - pr < DIA_GAP for py, pz, pr, *_ in placed):
                continue
            placed.append((y, z, r, rng.random() < 0.72, rng.random() < 0.30, (rng.random(), rng.random(), 0.0, 1.0)))
            break
    return placed


def build_diamonds(col):
    """Every piece: a hidden cleat on the wall, a 16 mm edge band, and a low pyramid (or a flat face) on top."""
    pieces = diamond_layout()
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    tone = bm.loops.layers.float_color.new("DiamondTone")
    cl = bmesh.new()
    xb = SIDE_X + DIA_STANDOFF
    xe = xb + DIA_EDGE
    for (yc, zc, r, faceted, smoked, t) in pieces:
        dirs = [(1, 0), (0, 1), (-1, 0), (0, -1)]
        nv0 = len(bm.verts)
        back = [bm.verts.new((xb, yc + dy * r, zc + dz * r)) for dy, dz in dirs]
        front = [bm.verts.new((xe, yc + dy * r, zc + dz * r)) for dy, dz in dirs]
        new_faces = []
        for k in range(4):
            k1 = (k + 1) % 4
            new_faces.append(bm.faces.new((back[k], back[k1], front[k1], front[k])))
        if faceted:
            apex = bm.verts.new((xe + 0.14 * r, yc, zc))
            for k in range(4):
                new_faces.append(bm.faces.new((front[k], front[(k + 1) % 4], apex)))
        else:
            new_faces.append(bm.faces.new(front))
        for f in new_faces:
            f.material_index = 1 if smoked else 0
            f.normal_update()
            if f.calc_center_median().x > xe - 1e-6 and f.normal.x < 0 or f.calc_center_median().x < xe - 1e-6 and \
                    (f.calc_center_median() - Vector((f.calc_center_median().x, yc, zc))).dot(f.normal) < 0:
                f.normal_flip()
        edges = {e for f in new_faces for e in f.edges if all(v.co.x > xb + 1e-6 for v in e.verts)}
        geom = bmesh.ops.bevel(bm, geom=list(edges), offset=0.0012, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
        bm.verts.ensure_lookup_table()
        piece_faces = {f for v in bm.verts[nv0:] for f in v.link_faces}
        uo, vo = random.random(), random.random()
        for f in piece_faces:
            f.normal_update()
            c = f.calc_center_median()
            sy = 1 if c.y >= yc else -1
            sz = 1 if c.z >= zc else -1
            e = Vector((0, 1, -sy * sz)).normalized()        # along the nearest outer edge: the grain follows it
            if not faceted and abs(f.normal.x) > 0.5:
                e = Vector((0, 0, 1))                         # flat pieces: one board, grain upright
            q = Vector((0, -e.z, e.y)) if abs(f.normal.x) > 0.5 else Vector((1, 0, 0))
            for l in f.loops:
                l[uvl].uv = (uo + l.vert.co.dot(q), vo + l.vert.co.dot(e))
                l[tone] = t
        # the cleat: a smaller diamond prism from the wall to the piece's back, in black
        rc = 0.45 * r
        cb = [cl.verts.new((SIDE_X - 0.001, yc + dy * rc, zc + dz * rc)) for dy, dz in dirs]
        cf = [cl.verts.new((xb + 0.0005, yc + dy * rc, zc + dz * rc)) for dy, dz in dirs]
        for k in range(4):
            k1 = (k + 1) % 4
            f = cl.faces.new((cb[k], cb[k1], cf[k1], cf[k]))
            f.normal_update()
            if (f.calc_center_median() - Vector((f.calc_center_median().x, yc, zc))).dot(f.normal) < 0:
                f.normal_flip()
    o = to_object("Diamond_Wall_Pieces", bm, col, [M_DIAMOND, M_DIAMOND_SMOKED])
    box_uv(cl, 1.0, "z")
    to_object("Diamond_Wall_Cleats", cl, col, [M_FELT])
    n_fac = sum(1 for p in pieces if p[3]); n_smk = sum(1 for p in pieces if p[4])
    vis = sum(1 for p in pieces if p[0] > -1.9 and p[1] < 1.5)
    log("diamonds", len(pieces), "| faceted", n_fac, "| smoked", n_smk, "| in the home view's area", vis)
    return o


# ================================================================= B: shelf
def build_shelf(col):
    o = rounded_box("Shelf_Board", col, (SHELF_X1 - SHELF_X0, SLAT_FRONT - SHELF_Y0, SHELF_T),
                    ((SHELF_X0 + SHELF_X1) / 2, (SHELF_Y0 + SLAT_FRONT) / 2, SHELF_Z0 + SHELF_T / 2), 0.0015, [M_SHELF], 2, "x")
    # LED profile under the shelf, near the wall, so it washes down the slats and onto the headphones
    bm = bmesh.new()
    x0, x1 = SHELF_X0 + 0.03, SHELF_X1 - 0.03
    y0, y1, zt, h, th = SLAT_FRONT - 0.040, SLAT_FRONT - 0.023, SHELF_Z0, 0.007, 0.0012
    sec = [(y0, zt), (y0, zt - h), (y0 + th, zt - h), (y0 + th, zt - th), (y1 - th, zt - th), (y1 - th, zt - h), (y1, zt - h), (y1, zt)]
    a = [bm.verts.new((x0, y, z)) for y, z in sec]
    b = [bm.verts.new((x1, y, z)) for y, z in sec]
    for i in range(len(sec)):
        j = (i + 1) % len(sec)
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(a))); bm.faces.new(b)
    d = [bm.verts.new(c) for c in ((x0 + 0.002, y0 + th, zt - h + 0.0015), (x1 - 0.002, y0 + th, zt - h + 0.0015),
                                   (x1 - 0.002, y1 - th, zt - h + 0.0015), (x0 + 0.002, y1 - th, zt - h + 0.0015))]
    f = bm.faces.new(d); f.material_index = 1
    finish_normals(bm)
    box_uv(bm, 1.0, "x")
    to_object("Shelf_LED_Profile", bm, col, [M_ALU, M_LED])
    return (x0 + x1) / 2, (y0 + y1) / 2, zt - h, x1 - x0


# ---------------------------------------------------------------- books
def place(objs, M):
    for o in objs:
        o.matrix_world = M @ o.matrix_world


def book(col, tag, h, w, t, cloth, title, ink, M):
    """Hardcover in book space: x across the thickness, y from the spine (0) to the fore-edge (+), z up.
    Boards 2.4 mm with a hinge groove, a rounded spine, the page block inset 3 mm, title on the spine."""
    bt, bulge, n_arc = 0.0024, min(0.0035, t * 0.14), 10
    def side(sign, inset):
        xs = sign * (t / 2 - inset)
        g = 0.0007 if inset == 0 else 0.0
        return [(xs, w - (0 if inset == 0 else 0.0)), (xs, 0.011), (xs - sign * g, 0.0078), (xs, 0.0055)]
    outer = side(-1, 0)
    inner = side(-1, bt)
    arc_o, arc_i = [], []
    for k in range(n_arc + 1):
        a = math.pi - math.pi * k / n_arc
        arc_o.append(((t / 2) * math.cos(a), -bulge * math.sin(a)))
        arc_i.append(((t / 2 - bt) * math.cos(a), 0.0026 - 0.0012 * math.sin(a)))
    outer = outer + arc_o + list(reversed(side(1, 0)))
    inner = inner + arc_i + list(reversed(side(1, bt)))
    bm = bmesh.new()
    def ring(z):
        return [bm.verts.new((x, y, z)) for x, y in outer], [bm.verts.new((x, y, z)) for x, y in inner]
    o0, i0 = ring(0.0)
    o1, i1 = ring(h)
    m = len(outer)
    for k in range(m - 1):
        bm.faces.new((o0[k], o0[k + 1], o1[k + 1], o1[k]))     # outside of the cover
        bm.faces.new((i0[k + 1], i0[k], i1[k], i1[k + 1]))     # inside
        bm.faces.new((o0[k + 1], o0[k], i0[k], i0[k + 1]))     # bottom edge of the boards
        bm.faces.new((o1[k], o1[k + 1], i1[k + 1], i1[k]))     # top edge
    for e in (0, m - 1):  # the boards' fore-edges
        bm.faces.new((o0[e], i0[e], i1[e], o1[e]))
    finish_normals(bm)
    box_uv(bm, 0.5, "z")
    cover = to_object(f"Book_{tag}_Cover", bm, col, [cloth], smooth=True)
    cover.data.set_sharp_from_angle(angle=math.radians(40))
    pw = t / 2 - bt - 0.0003
    pages = rounded_box(f"Book_{tag}_Pages", col, (2 * pw, w - 0.0025 - 0.003, h - 0.006),
                        (0, (0.0025 + w - 0.003) / 2, h / 2), 0.0004, [M_PAGES], 1, "z", 0.5)
    cu = bpy.data.curves.new(f"Book_{tag}_Legend", "FONT")
    cu.body = title; cu.size = min(0.0068, t * 0.34); cu.align_x = "CENTER"; cu.align_y = "CENTER"; cu.extrude = 0.00004
    cu.space_character = 1.15
    tx = bpy.data.objects.new(f"Book_{tag}_Legend", cu); col.objects.link(tx)
    tx.data.materials.append(ink)
    tx.matrix_world = Matrix.Translation((0, -bulge - 0.0001, h * 0.55)) @ Matrix(((0, 1, 0, 0), (0, 0, -1, 0), (-1, 0, 0, 0), (0, 0, 0, 1)))
    # a thin rule near the spine's foot, as cloth-bound spines carry
    rule = rounded_box(f"Book_{tag}_Rule", col, (t * 0.55, 0.0002, 0.0012), (0, -bulge - 0.00005, 0.022), 0.0, [ink])
    parts = [cover, pages, tx, rule]
    place(parts, M)
    return parts


def build_books(col):
    out = []
    zs = SHELF_TOP - SINK
    yb = SLAT_FRONT - 0.172  # spines 0.172 m in front of the slats
    specs = [("A", 0.235, 0.160, 0.032, "charcoal", "FIELD NOTES", M_INK_LIGHT),
             ("B", 0.215, 0.150, 0.024, "oat", "SIGNALS", M_INK_DARK),
             ("C", 0.245, 0.165, 0.030, "sage", "SYSTEMS", M_INK_LIGHT)]
    x = SHELF_X0 + 0.0015
    for i, (tag, h, w, t, cl, title, ink) in enumerate(specs):
        yaw = Matrix.Rotation(math.radians(random.uniform(-1.5, 1.5)), 4, "Z")
        if i < 2:
            M = Matrix.Translation((x + t / 2, yb + (0.172 - w) * 0.5, zs)) @ yaw
            x += t + 0.0006
        else:  # the last one leans left onto B: pivots on its bottom-left edge, its left face on B's top-right edge
            hb, phi = specs[1][1], math.radians(13)
            xp = x - 0.0006 + hb * math.tan(phi)
            M = (Matrix.Translation((xp + t / 2 * math.cos(phi), yb + (0.172 - w) * 0.5, zs + t / 2 * math.sin(phi)))
                 @ Matrix.Rotation(-phi, 4, "Y"))
            log("book C right foot x", round(xp + t * math.cos(phi), 4))
        out += book(col, tag, h, w, t, BOOK_CLOTH[cl], title, ink, M)
    return out


# ---------------------------------------------------------------- plant
PLANT_X, PLANT_Y = -0.515, SLAT_FRONT - 0.098


def build_plant(col):
    base = Vector((PLANT_X, PLANT_Y, SHELF_TOP - SINK))
    frame = (base, Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0)))
    # stoneware pot: foot ring, tapered wall, rounded rim, 5 mm wall; profile from the outer foot up, over, and down inside
    H, RB, RT, WT = 0.092, 0.042, 0.052, 0.005
    prof = [(0.0, 0.004), (RB - 0.007, 0.004), (RB - 0.006, 0.0), (RB - 0.002, 0.0), (RB, 0.002), (RB + 0.0006, 0.006)]
    for k in range(1, 7):
        s = k / 7
        prof.append((RB + (RT - RB) * s ** 1.15, 0.006 + (H - 0.010) * s))
    prof += [(RT, H - 0.002), (RT - 0.0012, H), (RT - WT + 0.0012, H), (RT - WT, H - 0.002),
             (RB - WT + 0.004, 0.012), (RB - WT, 0.010), (0.0, 0.010)]
    bm = bmesh.new()
    lathe(bm, prof, 64, frame)
    finish_normals(bm)
    box_uv(bm, 0.3, "z")
    pot = to_object("Plant_Pot", bm, col, [M_POT], smooth=True)
    pot.data.set_sharp_from_angle(angle=math.radians(50))
    # soil surface, slightly domed, 14 mm under the rim
    zs = H - 0.014
    bm = bmesh.new()
    lathe(bm, [(0.0, zs + 0.003), (0.02, zs + 0.002), (0.04, zs + 0.0005), (RT - WT - 0.0003, zs)], 48, frame)
    finish_normals(bm)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    box_uv(bm, 0.2, "y")
    to_object("Plant_Soil", bm, col, [M_SOIL], smooth=True)
    # a few top-dressing pebbles
    bm = bmesh.new()
    for k in range(14):
        a, rr = random.uniform(0, 2 * math.pi), random.uniform(0.012, 0.040)
        s = random.uniform(0.0035, 0.0065)
        g = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=s)
        sc = Vector((random.uniform(0.9, 1.3), random.uniform(0.8, 1.1), random.uniform(0.45, 0.6)))
        c = base + Vector((math.cos(a) * rr, math.sin(a) * rr, zs + 0.002 + s * 0.3))
        rot = Euler((0, 0, random.uniform(0, 6.28))).to_matrix()
        for v in g["verts"]:
            v.co = c + rot @ Vector((v.co.x * sc.x, v.co.y * sc.y, v.co.z * sc.z))
    box_uv(bm, 0.05, "z")
    to_object("Plant_Pebbles", bm, col, [M_PEBBLE], smooth=True)
    # snake plant: upright sword leaves, each a folded, twisted, tapering blade 2 mm thick
    leaves = [  # angle round the pot, base offset, length, width, lean, bend, twist
        (0.3, 0.010, 0.285, 0.034, 0.06, 0.08, 0.35), (1.2, 0.016, 0.240, 0.030, 0.14, 0.12, 0.6),
        (2.1, 0.020, 0.205, 0.028, 0.20, 0.18, -0.5), (3.0, 0.014, 0.262, 0.032, 0.10, 0.10, 0.45),
        (3.9, 0.021, 0.180, 0.026, 0.24, 0.22, -0.7), (4.8, 0.012, 0.230, 0.031, 0.12, 0.09, 0.55),
        (5.6, 0.018, 0.200, 0.027, 0.18, 0.16, -0.4), (0.75, 0.004, 0.300, 0.036, 0.02, 0.05, 0.25)]
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    up = Vector((0, 0, 1))
    for (ang, off, L, W, lean, bend, twist) in leaves:
        out = Vector((math.cos(ang), math.sin(ang), 0))
        if out.y > 0.3:  # keep the leaves off the slats behind
            lean *= 0.4
        p = base + out * off + Vector((0, 0, zs - 0.012))
        S, n = 14, 5
        rows = []
        for i in range(S + 1):
            s = i / S
            th = lean + bend * s * s
            T = (up * math.cos(th) + out * math.sin(th)).normalized()
            if i:
                p = p + T * (L / S)
            side0 = Vector((-out.y, out.x, 0))
            side = (Matrix.Rotation(twist * s, 3, T) @ side0).normalized()
            nrm = T.cross(side).normalized()
            wd = W * (0.4 + 0.6 * math.sin(math.pi * s * 0.85)) * (1 - s ** 6)
            row = []
            for j in range(n):
                q = (j / (n - 1)) * 2 - 1
                fold = (1 - q * q) * wd * 0.16
                v = bm.verts.new(p + side * (q * wd / 2) + nrm * fold)
                row.append(v)
            rows.append(row)
        for i in range(S):
            for j in range(n - 1):
                f = bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
                for l in f.loops:
                    ii = next(r for r in range(S + 1) if l.vert in rows[r]); jj = rows[ii].index(l.vert)
                    l[uvl].uv = (jj / (n - 1), ii / S * L / 0.06)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
    o = to_object("Plant_Leaves", bm, col, [M_LEAF], smooth=True)
    sol = o.modifiers.new("thick", "SOLIDIFY"); sol.thickness = 0.002; sol.offset = 0.0
    bpy.context.view_layer.objects.active = o
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
        bpy.ops.object.modifier_apply(modifier=sol.name)
    return pot


# ---------------------------------------------------------------- framed print
ART_X = -0.272


def build_frame(col):
    """Black-stained oak frame, 250 x 330 mm, 20 mm moulding, white mat with a bevelled window, print behind,
    hardboard back. Built standing in frame space (x width, z up, front toward -y, back face at y = 0), then
    leant 7 degrees back against the slats, resting on its rear bottom edge."""
    FW, FH, D = 0.250, 0.330, 0.022
    # moulding profile: (inset from the outer edge, depth from the back): back outer -> rounded front -> inner lip -> rebate
    prof = [(0.0, 0.0), (0.0, -D + 0.003), (0.0009, -D + 0.0009), (0.003, -D), (0.0160, -D), (0.0185, -D + 0.0015),
            (0.0195, -D + 0.004), (0.0195, -0.012), (0.0145, -0.012), (0.0145, 0.0)]
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    rings = []
    for d, y in prof:
        x0, x1, z0, z1 = -FW / 2 + d, FW / 2 - d, d, FH - d
        rings.append([bm.verts.new(c) for c in ((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1))])
    for i in range(len(rings) - 1):
        for k in range(4):
            k1 = (k + 1) % 4
            f = bm.faces.new((rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k]))
            horiz = k % 2 == 0  # bottom/top pieces run along x, the sides along z
            for l in f.loops:
                c = l.vert.co
                l[uvl].uv = ((i * 0.006) + (0.0 if horiz else 0.5), (c.x if horiz else c.z) * 1.0 + k * 0.23)
    # close the back between the outer edge and the rebate
    for k in range(4):
        k1 = (k + 1) % 4
        bm.faces.new((rings[-1][k], rings[-1][k1], rings[0][k1], rings[0][k]))
    finish_normals(bm)
    parts = [to_object("Art_Frame", bm, col, [M_FRAME])]
    # mitre joints: hairline seams across the four corners of the front face
    bm = bmesh.new()
    for cx, cz, sx, sz in ((-1, 0, 1, 1), (1, 0, -1, 1), (1, 1, -1, -1), (-1, 1, 1, -1)):
        ox, oz = cx * FW / 2, cz * FH
        a = Vector((ox, -D - 0.00005, oz)); b = Vector((ox + sx * 0.016, -D - 0.00005, oz + sz * 0.016))
        n = Vector((sz, 0, -sx)).normalized() * 0.00018
        bm.faces.new([bm.verts.new(c) for c in (a - n, b - n, b + n, a + n)])
    finish_normals(bm)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    parts.append(to_object("Art_Frame_Seam", bm, col, [M_INK_DARK]))
    # mat board (1.4 mm) with a bevelled window, and the print behind it
    ow, oh = FW - 2 * 0.0145 - 0.001, FH - 2 * 0.0145 - 0.001
    aw, ah = 0.150, 0.200
    ym, bev = -0.0105, 0.0014
    mb = (FH - ah) / 2 + 0.006  # slightly bottom-weighted mat, as framers cut it
    bm = bmesh.new()
    uvm = bm.loops.layers.uv.new("UVMap")
    def rect(x0, x1, z0, z1, y):
        return [bm.verts.new(c) for c in ((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1))]
    zc0 = 0.0145 + 0.0005
    outer = rect(-ow / 2, ow / 2, zc0, zc0 + oh, ym - bev)
    win_f = rect(-aw / 2 - bev, aw / 2 + bev, mb - bev, mb + ah + bev, ym - bev)
    win_b = rect(-aw / 2, aw / 2, mb, mb + ah, ym)
    for k in range(4):
        k1 = (k + 1) % 4
        bm.faces.new((outer[k], outer[k1], win_f[k1], win_f[k]))
        bm.faces.new((win_f[k], win_f[k1], win_b[k1], win_b[k]))
    finish_normals(bm)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    box_uv(bm, 0.3, "z")
    parts.append(to_object("Art_Mat", bm, col, [M_MAT]))
    bm = bmesh.new()
    uva = bm.loops.layers.uv.new("UVMap")
    pa = rect(-aw / 2 - 0.004, aw / 2 + 0.004, mb - 0.004, mb + ah + 0.004, ym + 0.0004)
    f = bm.faces.new(pa)
    for l in f.loops:
        c = l.vert.co
        l[uva].uv = ((c.x + aw / 2) / aw, (c.z - mb) / ah)
    if f.normal.y > 0:
        f.normal_flip()
    parts.append(to_object("Art_Sheet", bm, col, [M_ART]))
    bm = bmesh.new()
    pb = rect(-FW / 2 + 0.0146, FW / 2 - 0.0146, 0.0146, FH - 0.0146, -0.0015)
    f = bm.faces.new(pb)
    if f.normal.y < 0:
        f.normal_flip()
    box_uv(bm, 0.3, "z")
    parts.append(to_object("Art_Backing", bm, col, [M_BACKING]))
    # lean it: rotate about x so the top goes back to the slats, resting on the rear bottom edge
    phi = math.radians(7)
    y_base = SLAT_FRONT - FH * math.sin(phi) - 0.0004
    M = Matrix.Translation((ART_X, y_base, SHELF_TOP - SINK)) @ Matrix.Rotation(-phi, 4, "X")
    place(parts, M)
    top = M @ Vector((0, 0, FH))
    log("frame top back at y", round(top.y, 4), "z", round(top.z, 4))
    return top


# ---------------------------------------------------------------- picture light
def build_picture_light(col, art_top):
    z = art_top.z + 0.058
    x = ART_X
    bm = bmesh.new()
    # round wall plate on the slats
    lathe(bm, [(0.0, -0.008), (0.0215, -0.008), (0.024, -0.0066), (0.025, -0.002), (0.025, 0.0)], 48,
          (Vector((x, SLAT_FRONT, z)), Vector((0, 1, 0)), Vector((1, 0, 0)), Vector((0, 0, 1))))
    # shade: a 200 mm tube with domed end caps, its opening (diffuser) under it, angled back to the print
    L, R = 0.200, 0.0135
    yc, zc = SLAT_FRONT - 0.108, z - 0.012
    ax = Vector((1, 0, 0))
    lathe(bm, [(0.0, -L / 2 - 0.004), (R * 0.7, -L / 2 - 0.0028), (R, -L / 2), (R, L / 2), (R * 0.7, L / 2 + 0.0028), (0.0, L / 2 + 0.004)],
          48, (Vector((x, yc, zc)), ax, Vector((0, 1, 0)), Vector((0, 0, 1))))
    finish_normals(bm)
    box_uv(bm, 0.2, "x")
    shade = to_object("PictureLight_Body", bm, col, [M_PL], smooth=True)
    shade.data.set_sharp_from_angle(angle=math.radians(45))
    # the arm: a 7 mm tube from the plate, out and slightly down into the shade's back
    cu = bpy.data.curves.new("PictureLight_Arm", "CURVE"); cu.dimensions = "3D"
    cu.bevel_depth = 0.0035; cu.bevel_resolution = 4; cu.resolution_u = 16
    sp = cu.splines.new("BEZIER"); sp.bezier_points.add(1)
    p0, p1 = sp.bezier_points
    p0.co = (x, SLAT_FRONT - 0.008, z); p0.handle_left = (x, SLAT_FRONT, z); p0.handle_right = (x, SLAT_FRONT - 0.05, z + 0.012)
    p1.co = (x, yc + R * 0.6, zc + R * 0.6); p1.handle_left = (x, yc + 0.045, zc + 0.03); p1.handle_right = (x, yc, zc)
    arm = bpy.data.objects.new("PictureLight_Arm", cu); col.objects.link(arm); arm.data.materials.append(M_PL)
    bpy.context.view_layer.objects.active = arm
    with bpy.context.temp_override(object=arm, active_object=arm, selected_objects=[arm], selected_editable_objects=[arm]):
        bpy.ops.object.convert(target="MESH")
    # the diffuser strip on the shade's underside, facing the print
    aim = Vector((0, 0.95, -1.0)).normalized()
    side = Vector((1, 0, 0))
    up = side.cross(aim).normalized()
    c = Vector((x, yc, zc)) + aim * (R + 0.0002)
    bm = bmesh.new()
    hw, hh = L / 2 - 0.006, 0.0042
    f = bm.faces.new([bm.verts.new(c + side * sx * hw + up * sy * hh) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    if f.normal.dot(aim) < 0:
        f.normal_flip()
    box_uv(bm, 0.2, "x")
    to_object("PictureLight_Diffuser", bm, col, [M_PL_LED])
    return c, aim


# ---------------------------------------------------------------- speaker
def build_speaker(col):
    W, H, D, FOOT = 0.135, 0.215, 0.165, 0.003
    cx, cy, yaw = 0.168, SLAT_FRONT - 0.097, math.radians(14)
    parts = []
    cab = rounded_box("Speaker_Cabinet", col, (W, D, H), (0, 0, FOOT + H / 2), 0.006, [M_SPK], 3, "z")
    # driver openings in the baffle
    cuts = []
    for name, r, zz in (("w", 0.0462, FOOT + 0.078), ("t", 0.0170, FOOT + 0.168)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r, depth=0.04, location=(0, -D / 2, zz), rotation=(math.pi / 2, 0, 0))
        cuts.append(bpy.context.active_object)
    for k, cut in enumerate(cuts):
        mod = cab.modifiers.new(f"cut{k}", "BOOLEAN"); mod.object = cut; mod.operation = "DIFFERENCE"; mod.solver = "EXACT"
        with bpy.context.temp_override(object=cab, active_object=cab, selected_objects=[cab]):
            bpy.ops.object.modifier_apply(modifier=mod.name)
    for cut in cuts:
        bpy.data.objects.remove(cut, do_unlink=True)
    parts.append(cab)
    yf = -D / 2
    out = Vector((0, -1, 0))
    # woofer: trim ring, rubber surround roll, paper cone, dust cap (profile r, height out of the baffle)
    wz = FOOT + 0.078
    prof = [(0.0535, 0.0), (0.0535, 0.0022), (0.0515, 0.0034), (0.0480, 0.0030), (0.0462, 0.0012), (0.0458, 0.0),
            (0.0450, 0.0016), (0.0432, 0.0036), (0.0412, 0.0042), (0.0392, 0.0034), (0.0378, 0.0012), (0.0372, 0.0),
            (0.0300, -0.0040), (0.0210, -0.0085), (0.0150, -0.0108), (0.0148, -0.0098), (0.0118, -0.0068), (0.0075, -0.0052), (0.0, -0.0046)]
    mats = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3]
    bm = bmesh.new()
    lathe(bm, prof, 72, (Vector((0, yf, wz)), out, Vector((1, 0, 0)), Vector((0, 0, 1))), mats)
    # tweeter: faceplate, shallow waveguide, silk dome
    tz = FOOT + 0.168
    prof = [(0.0285, 0.0), (0.0285, 0.0018), (0.0268, 0.0029), (0.0230, 0.0026), (0.0175, 0.0002), (0.0142, -0.0022),
            (0.0136, -0.0024), (0.0122, -0.0008), (0.0094, 0.0012), (0.0052, 0.0024), (0.0, 0.0028)]
    mats = [0, 0, 0, 0, 0, 0, 1, 4, 4, 4]
    lathe(bm, prof, 64, (Vector((0, yf, tz)), out, Vector((1, 0, 0)), Vector((0, 0, 1))), mats)
    finish_normals(bm)
    box_uv(bm, 0.2, "z")
    drv = to_object("Speaker_Drivers", bm, col, [M_TRIM, M_SURROUND, M_CONE, M_DOME, M_DOME], smooth=True)
    drv.data.set_sharp_from_angle(angle=math.radians(40))
    parts.append(drv)
    # four screws in the woofer trim ring, and four rubber feet
    bm = bmesh.new()
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        g = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=6, radius=0.0021)
        for v in g["verts"]:
            v.co = Vector((math.cos(a) * 0.0497 + v.co.x, yf - 0.0026 + v.co.y * 0.45, wz + math.sin(a) * 0.0497 + v.co.z))
    finish_normals(bm)
    box_uv(bm, 0.05, "z")
    parts.append(to_object("Speaker_Screws", bm, col, [M_SCREW], smooth=True))
    bm = bmesh.new()
    for sx in (-1, 1):
        for sy in (-1, 1):
            lathe(bm, [(0.0, 0.0), (0.0075, 0.0), (0.0082, 0.0008), (0.0082, FOOT + 0.0005), (0.0, FOOT + 0.0005)], 24,
                  (Vector((sx * (W / 2 - 0.016), sy * (D / 2 - 0.016), 0)), Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0))))
    finish_normals(bm)
    box_uv(bm, 0.05, "z")
    parts.append(to_object("Speaker_Feet", bm, col, [M_FOOT], smooth=True))
    # rear bass port (faces the slats)
    bm = bmesh.new()
    lathe(bm, [(0.0175, 0.0), (0.0175, 0.0012), (0.0140, 0.0016), (0.0128, 0.0), (0.0128, -0.05)], 48,
          (Vector((0, D / 2, FOOT + 0.06)), Vector((0, 1, 0)), Vector((1, 0, 0)), Vector((0, 0, 1))))
    finish_normals(bm)
    box_uv(bm, 0.05, "z")
    parts.append(to_object("Speaker_Port", bm, col, [M_TRIM], smooth=True))
    M = Matrix.Translation((cx, cy, SHELF_TOP - SINK)) @ Matrix.Rotation(yaw, 4, "Z")
    place(parts, M)
    # stay on the shelf and off the slats
    pts = [cab.matrix_world @ Vector(c) for c in cab.bound_box]
    log("speaker x", round(min(p.x for p in pts), 4), round(max(p.x for p in pts), 4),
        "y", round(min(p.y for p in pts), 4), round(max(p.y for p in pts), 4))
    return parts


# ---------------------------------------------------------------- lights (dark theme)
def area_light(name, loc, size, energy, kel, aim=None, rot=None, spread=None):
    ld = bpy.data.lights.new(name, "AREA"); ld.shape = "RECTANGLE"; ld.size, ld.size_y = size
    ld.energy = energy; ld.color = kelvin(kel)
    if spread is not None:
        ld.spread = spread
    o = bpy.data.objects.new(name, ld); lights_dark.objects.link(o); o.location = loc
    if aim is not None:
        o.rotation_euler = Vector(aim).to_track_quat("-Z", "X").to_euler()
    elif rot is not None:
        o.rotation_euler = rot
    return o


# ================================================================= run
edit_room()
build_diamonds(cols["Room_Diamonds"])
last_x = build_slats(cols["Room_Slats"])
build_cove(cols["Room_Slats"], last_x + (PITCH - SLAT_W) / 2)
lx, ly, lz, llen = build_shelf(cols["Room_Shelf"])
build_books(cols["Room_Shelf"])
build_plant(cols["Room_Shelf"])
art_top = build_frame(cols["Room_Shelf"])
pl_c, pl_aim = build_picture_light(cols["Room_Shelf"], art_top)
wy0, wy1 = build_side_cove(cols["Room_Diamonds"])
build_speaker(cols["Room_Shelf"])

# convert the spine titles to meshes (baked onto the spines; "Legend" keeps them out of the low-poly)
for t in [o for o in cols["Room_Shelf"].objects if o.type == "FONT"]:
    with bpy.context.temp_override(object=t, active_object=t, selected_objects=[t], selected_editable_objects=[t]):
        bpy.ops.object.convert(target="MESH")

area_light("LED_Cove", ((X0 + last_x) / 2, SLAT_FRONT - 0.013, Z1 - 0.0105), (last_x - X0, 0.010), 55.0, 2700,
           rot=(math.radians(14), 0, 0), spread=math.radians(150))
area_light("LED_Shelf", (lx, ly, lz - 0.0005), (llen, 0.010), 5.0, 2700,
           rot=(math.radians(18), 0, 0), spread=math.radians(150))
area_light("Picture_Light", tuple(pl_c + pl_aim * 0.001), (0.19, 0.008), 1.2, 2900, aim=pl_aim, spread=math.radians(120))
area_light("LED_Wash", (SIDE_X + 0.013, (wy0 + wy1) / 2, Z1 - 0.0105), (0.010, wy1 - wy0), 140.0, 2700,
           rot=(0, math.radians(14), 0), spread=math.radians(150))

for c in cols.values():
    n = len(c.objects)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in c.objects if o.type == "MESH")
    log("collection", c.name, "objects", n, "tris", tris)
if bpy.app.background:   # in a live Blender, leave saving to the user
    bpy.ops.wm.save_mainfile()
    log("saved", bpy.data.filepath)
