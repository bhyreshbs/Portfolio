"""Headless bake of one workbench group.

Run (portable Blender, background):
  blender.exe -b assets-src/blender/workbench/workbench.blend --python scripts/assets/bake.py -- \
      --group env --theme dark --size 1024 --samples 64 --out assets-src/bake/test

Groups are defined in GROUPS below. For each group the script
  1. makes world-space low-poly copies (decals/cutters left out),
  2. unwraps and packs them into one atlas,
  3. bakes COMBINED from the original (high-poly) objects onto the copies,
  4. saves <out>/<group>_<theme>.png, <group>_low.blend and <group>_<theme>.glb.
workbench.blend itself is never saved.
"""
import bpy, bmesh, sys, os, re, time, argparse, math

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--group", required=True)
ap.add_argument("--theme", default="dark")
ap.add_argument("--size", type=int, default=1024)
ap.add_argument("--samples", type=int, default=64)
ap.add_argument("--out", required=True)
ap.add_argument("--albedo", action="store_true", help="bake flat colour only (no lighting): for parts that move, like the polaroid card")
ap.add_argument("--frame", default="", help="export the mesh in a local frame: an object name (its world matrix) or 'axis' (long axis, nib at +x); writes <group>_frame.json")
ap.add_argument("--dry", action="store_true", help="unwrap + report density only, no bake")
ap.add_argument("--decimate", type=float, default=0.0, help="target tris for the whole group (0 = none)")
a = ap.parse_args(argv)

T0 = time.time()
def log(*s):
    print("BAKE| %6.1fs |" % (time.time() - T0), *s, flush=True)

os.makedirs(a.out, exist_ok=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- groups
PEN = re.compile(r"^(Pen_Bic|Pen_Black|Pen_Copper|Pen_Pencil|Pen_Retract|Pen_Steel|PenCup)")
SCREENS = {"Screen", "Laptop_Screen"}
GROUPS = {
    "env":   lambda o: o.users_collection[0].name in ("Room", "Desk", "Chargers"),
    "tech":  lambda o: (o.users_collection[0].name in ("Monitor", "Laptop", "Keyboard", "Mouse")
                        and not PEN.match(o.name) and o.name not in SCREENS)
                       or o.name in ("Polaroid_Stand", "Polaroid_Stand_Felt", "Polaroid_Stand_Rest"),
    "card":  lambda o: o.name in ("Polaroid_Card", "Polaroid_Photo"),
    # the stylus and the tablet's display are separate, live parts (see "stylus" and "screens")
    "items": lambda o: (o.users_collection[0].name in ("Headphones", "Controller", "Tablet")
                        or PEN.match(o.name)) and o.name not in ("Pencil_Body", "Pad_Display"),
    "stylus": lambda o: o.name == "Pencil_Body",
}
# relative texel density (hero surfaces high, big dark room low)
DENS_W = [  # (regex, relative texel density) - first match wins; lettering/fine detail lives on the high ones
    (r"^(Wall_Back|Wall_Left|Floor)$", 0.02), (r"^Skirting$", 0.1), (r"^Wall_Socket", 0.5),
    (r"^Desk_Top$", 8.0), (r"^Charger_", 10.0),
    (r"^Kb_Keycaps$", 16.0), (r"^Kb_Knob$", 6.0), (r"^Kb_(Label|Port_Strip|Rail)", 3.0),
    (r"^Lap_Keys$", 8.0), (r"^Lap_(Trackpad|TouchID|Port|Hinge|Camera|Gasket|Bezel)", 4.0),
    (r"^(Lap_Base|Lap_Lid)$", 4.0), (r"^Stand_", 3.0),
    (r"^Ctrl_Body$", 8.0),
    (r"^Bar_", 3.0),
    (r"^Mon_(Column|Base|Collar|Bezel|Power|Seam)", 3.0), (r"^Mon_(Housing|Rear_Cover)", 1.0),
    (r"^Mon_", 1.5),
    (r"^Pen_", 4.0), (r"^PenCup", 2.5),
    (r"^Mouse_Body$", 10.0),
    (r"^(Mouse_|Pencil_Body|Pad_)", 3.0),
]
def density(name):
    n = name.replace("low_", "")
    for rx, w in DENS_W:
        if re.match(rx, n): return w
    return 1.0
LEFT_OUT = re.compile(r"Legend|Logo|Icons|Stitch|Print|Seam|Cutter|LegHole|PlateSlot|FlatCut|Mesh_plain")

# ---------------------------------------------------------------- theme
ns = {}
exec(bpy.data.texts["theme_switch.py"].as_string(), ns)
ns["set_theme"](a.theme)
log("theme", a.theme)

# ---------------------------------------------------------------- GPU
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
scene.cycles.device = "GPU"
scene.cycles.samples = a.samples
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.01
scene.cycles.use_denoising = False

# ---------------------------------------------------------------- screens (no bake: own UV, site swaps the texture)
if a.group == "screens":
    # One GLB, three meshes (monitor, laptop, tablet) sharing ONE blank material: the site gives each
    # its own live canvas texture, so nothing here is baked. UVs run 0..1 across each screen, top = v 1.
    from mathutils import Vector
    dg0 = bpy.context.evaluated_depsgraph_get()
    m = bpy.data.materials.new("screen"); m.use_nodes = True
    bs = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"); bs.inputs["Base Color"].default_value = (0.02, 0.02, 0.02, 1)
    # Blender only exports UVs for a material that uses a texture: give it a 4 px dummy one (pack-models.mjs strips it again)
    dummy = bpy.data.images.new("screen_uv_dummy", 4, 4)
    tn = m.node_tree.nodes.new("ShaderNodeTexImage"); tn.image = dummy
    m.node_tree.links.new(tn.outputs["Color"], bs.inputs["Base Color"])
    made = []
    for src, outname in (("Screen", "screen_monitor"), ("Laptop_Screen", "screen_laptop"), ("Pad_Display", "screen_tablet")):
        o = bpy.data.objects[src]
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg0)); me.transform(o.matrix_world)
        if src == "Pad_Display":
            # no UVs on the tablet display: project onto its own plane, top toward the pen-magnet edge
            mag = bpy.data.objects["Pen_Magnet_Zone"]
            mc = sum(((mag.matrix_world @ v.co) for v in mag.data.vertices), Vector()) / len(mag.data.vertices)
            c = sum((v.co for v in me.vertices), Vector()) / len(me.vertices)
            n = Vector((0, 0, 1))
            up = (mc - c); up = (up - n * up.dot(n)).normalized(); right = up.cross(n).normalized()
            ws = [(v.co - c).dot(right) for v in me.vertices]; hs = [(v.co - c).dot(up) for v in me.vertices]
            w, h = max(ws) - min(ws), max(hs) - min(hs)
            while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
            uvl = me.uv_layers.new(name="UVMap")
            for poly in me.polygons:
                for li in poly.loop_indices:
                    v = me.vertices[me.loops[li].vertex_index].co
                    uvl.data[li].uv = (((v - c).dot(right)) / w + 0.5, ((v - c).dot(up)) / h + 0.5)
            # face up
            for poly in me.polygons:
                if poly.normal.z < 0: poly.flip()
            me.update()
        me.materials.clear(); me.materials.append(m)
        ob = bpy.data.objects.new(outname, me); scene.collection.objects.link(ob); made.append(ob)
        log(outname, "tris", sum(len(p.vertices) - 2 for p in me.polygons), "uv", [u.name for u in me.uv_layers])
    bpy.ops.object.select_all(action="DESELECT")
    for ob in made: ob.select_set(True)
    bpy.context.view_layer.objects.active = made[0]
    glb = os.path.join(a.out, "screens.glb")
    bpy.ops.export_scene.gltf(filepath=glb, use_selection=True, export_format="GLB", export_apply=True, export_yup=True)
    log("wrote", glb, os.path.getsize(glb) // 1024, "KB")
    log("DONE"); sys.exit(0)

# ---------------------------------------------------------------- sources
sel = GROUPS[a.group]
meshes = [o for o in bpy.data.objects
          if o.type in ("MESH", "CURVE") and not o.hide_render and not o.hide_get() and sel(o)]
high = []
hcol = bpy.data.collections.new("BakeHigh_" + a.group); scene.collection.children.link(hcol)
_dg0 = bpy.context.evaluated_depsgraph_get()
for o in meshes:
    if o.type == "CURVE":  # curves are not valid bake sources: use a world-space mesh copy that keeps the materials
        me = bpy.data.meshes.new_from_object(o.evaluated_get(_dg0)); me.transform(o.matrix_world)
        c = bpy.data.objects.new("hi_" + o.name, me); hcol.objects.link(c); high.append(c)
    else:
        high.append(o)
low_src = [o for o in meshes if not LEFT_OUT.search(o.name)]
log("group", a.group, "high objs", len(high), "low objs", len(low_src))

dg = bpy.context.evaluated_depsgraph_get()
col = bpy.data.collections.new("BakeLow_" + a.group)
scene.collection.children.link(col)

lows = []
for o in low_src:
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    me.transform(o.matrix_world)
    _mi = me.attributes.new("src_mat", "INT", "FACE")
    _mi.data.foreach_set("value", [p.material_index for p in me.polygons])
    me.materials.clear()
    # one uniform UV layer: parts carry differently named layers (OakUV, UVMap...) and join() pairs them by index
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name="BakeUV")
    if not me.polygons:
        bpy.data.meshes.remove(me); continue
    n = bpy.data.objects.new("low_" + o.name, me)
    col.objects.link(n)
    lows.append(n)

# unwrap each part (area-weighted so texel density is even), then join and pack
bpy.ops.object.select_all(action="DESELECT")
for n in lows:
    n.select_set(True)
bpy.context.view_layer.objects.active = lows[0]
for n in lows:
    bpy.ops.object.select_all(action="DESELECT")
    n.select_set(True); bpy.context.view_layer.objects.active = n
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(88), island_margin=0.002, area_weight=0.6)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    # texel density: uv_area = 3D area * weight (relative across the whole group)
    bm = bmesh.new(); bm.from_mesh(n.data); uvl = bm.loops.layers.uv.active
    a3 = sum(f.calc_area() for f in bm.faces)
    au = 0.0
    for f in bm.faces:
        pts = [l[uvl].uv for l in f.loops]
        au += abs(sum(pts[i].x * pts[(i + 1) % len(pts)].y - pts[(i + 1) % len(pts)].x * pts[i].y for i in range(len(pts)))) / 2
    if au > 0 and a3 > 0:
        k = math.sqrt(a3 * density(n.name) / au)
        from mathutils import Vector
        loops = [l for f in bm.faces for l in f.loops]
        c = Vector((sum(l[uvl].uv.x for l in loops) / len(loops), sum(l[uvl].uv.y for l in loops) / len(loops)))
        for f in bm.faces:
            for l in f.loops:
                l[uvl].uv = (l[uvl].uv - c) * k
    bm.to_mesh(n.data); bm.free()
log("unwrapped", len(lows))

def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
KEEP = {"Mouse_Body": 26000, "Kb_Keycaps": 20000}  # minimum triangles kept for hero parts
PROTECT = 3000  # smaller parts (pens, caps, feet, stands...) are never decimated
if a.decimate:
    # 1) flat-area cleanup: removes coplanar triangles, no visible change
    for n in lows:
        if tris(n) < PROTECT: continue
        m = n.modifiers.new("dis", "DECIMATE"); m.decimate_type = "DISSOLVE"; m.angle_limit = math.radians(1.0)
        m.delimit = {"SEAM", "UV", "MATERIAL"}
        bpy.context.view_layer.objects.active = n
        bpy.ops.object.modifier_apply(modifier=m.name)
    # 2) collapse only what is still over budget (KEEP parts get their own floor)
    keep = {n: KEEP[n.name[4:]] for n in lows if n.name[4:] in KEEP and tris(n) >= PROTECT}
    small = sum(tris(n) for n in lows if tris(n) < PROTECT)
    fixed = small + sum(min(k, tris(n)) for n, k in keep.items())
    rest = sum(tris(n) for n in lows if tris(n) >= PROTECT and n not in keep)
    ratio = min(1.0, max(0.02, (a.decimate - fixed) / max(rest, 1)))
    log("after dissolve: small %d keep %d rest %d" % (small, fixed - small, rest))
    for n in lows:
        if tris(n) < PROTECT: continue
        r = min(1.0, keep[n] / tris(n)) if n in keep else ratio
        if r >= 1: continue
        m = n.modifiers.new("dec", "DECIMATE"); m.ratio = r
        m.delimit = {"SEAM", "UV"}
        bpy.context.view_layer.objects.active = n
        bpy.ops.object.modifier_apply(modifier=m.name)
    log("collapse ratio %.3f" % ratio)

ranges = []
_i = 0
for n in lows:
    ranges.append((n.name[4:], _i, _i + len(n.data.polygons))); _i += len(n.data.polygons)
bpy.ops.object.select_all(action="DESELECT")
for n in lows: n.select_set(True)
bpy.context.view_layer.objects.active = lows[0]
bpy.ops.object.join()
low = bpy.context.view_layer.objects.active
low.name = a.group + "_low"
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True, margin=0.0006, shape_method="CONCAVE")
bpy.ops.object.mode_set(mode="OBJECT")
# coverage report
bm = bmesh.new(); bm.from_mesh(low.data); uv = bm.loops.layers.uv.active
cov = 0.0
for f in bm.faces:
    pts = [l[uv].uv for l in f.loops]
    cov += abs(sum(pts[i].x * pts[(i + 1) % len(pts)].y - pts[(i + 1) % len(pts)].x * pts[i].y for i in range(len(pts)))) / 2
bm.free()
log("low tris", sum(len(p.vertices) - 2 for p in low.data.polygons), "uv coverage %.0f%%" % (cov * 100))

# texel density report (mm per pixel) for objects of interest
_bm = bmesh.new(); _bm.from_mesh(low.data); _uv = _bm.loops.layers.uv.active; _bm.faces.ensure_lookup_table()
for name, i0, i1 in ranges:
    if not re.match(r"(Kb_Keycaps|Kb_Knob|Lap_Keys|Lap_Trackpad|Ctrl_Body|Mouse_Body|Bar_Sleeve|Pencil_Body|Pad_Body|Desk_Top|PenCup_Shell|Pen_BicA_Cap|Pen_Pencil_Body|Mon_Housing|Mon_Column|Mon_Base_Disc|Lap_Base|Lap_Lid|Stand_Side_L)", name): continue
    a3 = au = 0.0
    for f in _bm.faces[i0:i1]:
        a3 += f.calc_area()
        pts = [l[_uv].uv for l in f.loops]
        au += abs(sum(pts[i].x * pts[(i + 1) % len(pts)].y - pts[(i + 1) % len(pts)].x * pts[i].y for i in range(len(pts)))) / 2
    if au > 0: log("DENS %-14s %.2f mm/px  (%d tris)" % (name, 1000 * math.sqrt(a3 / au) / a.size, i1 - i0))
_bm.free()
if a.dry:
    log("DRY RUN DONE"); sys.exit(0)

# ---------------------------------------------------------------- bake material
img = bpy.data.images.new("bake_" + a.group, a.size, a.size, alpha=False, float_buffer=True)
mat = bpy.data.materials.new("bake_" + a.group)
mat.use_nodes = True
nt = mat.node_tree
tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = img
nt.nodes.active = tex
low.data.materials.append(mat)

low.visible_shadow = False
low.visible_diffuse = False
low.visible_glossy = False
low.visible_transmission = False
low.visible_volume_scatter = False

bpy.context.view_layer.update()
bpy.ops.object.select_all(action="DESELECT")
for o in high: o.select_set(True)
low.select_set(True)
bpy.context.view_layer.objects.active = low

bake_blend = os.path.join(a.out, a.group + "_prebake.blend")
bpy.ops.wm.save_as_mainfile(filepath=bake_blend, copy=True)
log("saved", bake_blend)

b = scene.render.bake
b.use_selected_to_active = True
b.cage_extrusion = 0.004
b.max_ray_distance = 0.012
b.margin = 8
b.margin_type = "EXTEND"
b.use_clear = True
log("baking", a.size, "px", a.samples, "samples", "ALBEDO" if a.albedo else "")
if a.albedo:
    scene.view_settings.view_transform = "Standard"; scene.view_settings.look = "None"
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
else:
    bpy.ops.object.bake(type="COMBINED")
log("bake done")

# brightness report per source object (linear mean of face-centre texels)
W = a.size; px = list(img.pixels)
bm = bmesh.new(); bm.from_mesh(low.data); uvl = bm.loops.layers.uv.active; bm.faces.ensure_lookup_table()
for name, i0, i1 in ranges:
    vals = []
    for f in bm.faces[i0:i1][:400]:
        u = sum(l[uvl].uv.x for l in f.loops) / len(f.loops); v = sum(l[uvl].uv.y for l in f.loops) / len(f.loops)
        k = (min(W - 1, int(v * W)) * W + min(W - 1, int(u * W))) * 4
        vals.append((px[k] + px[k + 1] + px[k + 2]) / 3)
    if vals: log("LUM %-22s mean %.4f max %.4f" % (name, sum(vals) / len(vals), max(vals)))
bm.free(); del px
tag = "flat" if a.albedo else a.theme
png = os.path.join(a.out, "%s_%s.png" % (a.group, tag))
img.save_render(png, scene=scene)
log("wrote", png)
if not a.albedo:
    import subprocess
    dn = png.replace(".png", "_dn.png")
    subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python",
                    os.path.join(os.path.dirname(os.path.abspath(__file__)), "denoise.py"), "--", png, dn],
                   check=True, stdout=subprocess.DEVNULL)
    log("denoised", dn)
    png = dn

# UV rectangles the site needs (card: photo face, back face, for drawing text / swapping the photo)
if a.group == "card":
    import json
    bm = bmesh.new(); bm.from_mesh(low.data); uvl = bm.loops.layers.uv.active; bm.faces.ensure_lookup_table()
    mi = bm.faces.layers.int.get("src_mat")
    def box(faces):
        us = [l[uvl].uv for f in faces for l in f.loops]
        return [round(min(u.x for u in us), 5), round(min(u.y for u in us), 5), round(max(u.x for u in us), 5), round(max(u.y for u in us), 5)]
    r = {n: (i0, i1) for n, i0, i1 in ranges}
    photo = bm.faces[r["Polaroid_Photo"][0]:r["Polaroid_Photo"][1]]
    c0, c1 = r["Polaroid_Card"]
    back = [f for f in bm.faces[c0:c1] if f[mi] == 1]
    out = {"photo_uv_box_x0y0x1y1": box(photo), "back_uv_box_x0y0x1y1": box(back) if back else None}
    json.dump(out, open(os.path.join(a.out, "card_uv.json"), "w"), indent=1); log("card uv", out)
    bm.free()

# ---------------------------------------------------------------- local frame (stylus, card)
from mathutils import Matrix, Vector
_C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))  # Blender -> glTF axes
if a.frame:
    import json as _json
    vs = [v.co.copy() for v in low.data.vertices]
    extra = {}
    if a.frame == "axis":
        import numpy as _np
        P = _np.array([[v.x, v.y, v.z] for v in vs]); mu = P.mean(axis=0)
        _, _, vt = _np.linalg.svd(P - mu, full_matrices=False)
        ax = Vector(vt[0]); t = (P - mu) @ vt[0]
        span = t.max() - t.min()
        def radius(mask):
            q = P[mask] - mu; q = q - _np.outer(q @ vt[0], vt[0]); return float(_np.linalg.norm(q, axis=1).mean())
        r_hi = radius(t > t.max() - 0.12 * span); r_lo = radius(t < t.min() + 0.12 * span)
        if r_hi > r_lo: ax = -ax; t = -t   # the nib is the thinner end: make it +x
        xdir = ax.normalized()
        ydir = (Vector((0, 0, 1)) - xdir * xdir.z)
        if ydir.length < 1e-3: ydir = Vector((0, 1, 0)) - xdir * xdir.y
        ydir.normalize(); zdir = xdir.cross(ydir).normalized()
        mid = (t.max() + t.min()) / 2
        origin = Vector(mu) + xdir * mid
        F = Matrix((xdir, ydir, zdir)).transposed().to_4x4(); F.translation = origin
        extra = {"halfLength": round(float(span) / 2, 5)}
    else:
        F = bpy.data.objects[a.frame].matrix_world.copy()
    low.data.transform(F.inverted())
    mg = _C @ F @ _C.inverted(); loc, rot, _s = mg.decompose()
    info = {"position": [round(x, 5) for x in loc], "quaternion": [round(rot.x, 6), round(rot.y, 6), round(rot.z, 6), round(rot.w, 6)], **extra}
    _json.dump(info, open(os.path.join(a.out, a.group + "_frame.json"), "w"), indent=1)
    log("frame", info)

# ---------------------------------------------------------------- export
for h in high: h.hide_set(True)
final = bpy.data.materials.new("%s_%s" % (a.group, "flat" if a.albedo else a.theme))
final.use_nodes = True
fn = final.node_tree
bsdf = next(n for n in fn.nodes if n.type == "BSDF_PRINCIPLED")
ti = fn.nodes.new("ShaderNodeTexImage")
ti.image = bpy.data.images.load(png)
ti.image.colorspace_settings.name = "sRGB"
fn.links.new(ti.outputs["Color"], bsdf.inputs["Base Color"])
low.data.materials.clear(); low.data.materials.append(final)
bpy.ops.object.select_all(action="DESELECT"); low.select_set(True)
bpy.context.view_layer.objects.active = low
glb = os.path.join(a.out, "%s_%s.glb" % (a.group, tag))
bpy.ops.export_scene.gltf(filepath=glb, use_selection=True, export_format="GLB",
                          export_apply=True, export_yup=True)
log("wrote", glb, os.path.getsize(glb) // 1024, "KB")
log("DONE")
