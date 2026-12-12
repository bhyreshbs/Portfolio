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

a.out = os.path.abspath(a.out)   # image.save() resolves relative paths against the blend, not the cwd
os.makedirs(a.out, exist_ok=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- groups
PEN = re.compile(r"^(Pen_Bic|Pen_Black|Pen_Copper|Pen_Pencil|Pen_Retract|Pen_Steel|PenCup)")
SCREENS = {"Screen", "Laptop_Screen"}
def _col(o): return o.users_collection[0].name
def _room(o): return _col(o) == "Room" or _col(o).startswith("Room_")  # Room and its child collections (slats, shelf, sign...)
FLOOR = {"Floor", "Rug"}
GROUPS = {
    # the room is three atlases: the walls and everything on them, the floor and the rug, the desk and the chargers
    "room":  lambda o: _room(o) and o.name not in FLOOR,
    "floor": lambda o: o.name in FLOOR,
    "desk":  lambda o: _col(o) in ("Desk", "Chargers"),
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
    # room: the side wall and the slats fill most of the frame; the felt shows only in the gaps, the back wall not at all
    (r"^(Wall_Left|Skirting|Slat_Wall_Slats|Floor|Rug)$", 1.0), (r"^Wall_Back$", 0.2), (r"^Slat_Wall_Felt$", 0.35),
    (r"^(Slat_Wall_Cove|Side_Wall_Cove)$", 0.5), (r"^Diamond_", 1.5), (r"^Wall_Light_Bar", 1.5),
    (r"^(Sign_|Wall_Socket)", 4.0), (r"^(Book_|Art_|Plant_|Speaker_|Shelf_|PictureLight)", 2.5),
    (r"^Desk_Top$", 3.0), (r"^Charger_", 4.0), (r"^Desk_", 1.0),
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
FAR = 0.03  # faces no camera stop can see (undersides, backs, room outside the frame): a few texels, never holes
def density(name):
    n = name.replace("low_", "")
    k = FAR if n.endswith("~far") else 1.0
    n = n.replace("~far", "")
    for rx, w in DENS_W:
        if re.match(rx, n): return w * k
    return k
UNFOLD = re.compile(r"^Slat_Wall_Slats$")
LEFT_OUT = re.compile(r"Legend|Logo|Icons|Stitch|Print|Seam|Cutter|LegHole|PlateSlot|FlatCut|Mesh_plain")

# ---------------------------------------------------------------- theme
ns = {}
exec(bpy.data.texts["theme_switch.py"].as_string(), ns)
ns["set_theme"](a.theme)
if a.theme == "light":
    # the daylight for the room as it is now (theme_switch.py in the .blend still holds the first, pre-upgrade light theme)
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "theme-light.py")).read(), {"__name__": "theme_light", "log": log})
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

# ---------------------------------------------------------------- what the site's camera can see
# Texels go where the camera looks. The camera set is read from Scene.tsx: every stop (wide and tall), the
# flights between any two stops (navigation jumps go straight there, with their lift) and the intro move.
# Faces no camera can see (desk underside, object bottoms, monitor rear, the room outside the frame, the floor
# under the rug) are split into a "<name>~far" part with FAR density: kept, so a pose between samples never
# shows a hole, but they no longer take a third of the atlas. Big faces are cut on a 10 cm grid first, so a
# wall or the floor is split along the edge of the frame instead of all-or-nothing.
import numpy as np
from mathutils import Vector
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CULL = a.group not in ("stylus", "card")   # these two move: any side can face the camera
OCCLUDE = {"Floor", "Wall_Back"}           # big planes that are hidden behind something (the rug, the felt)
GRID = 0.10

def site_cameras():
    src = open(os.path.join(ROOT, "src", "components", "workbench", "Scene.tsx"), encoding="utf8").read()
    num = r"(-?[\d.]+)"
    vec = r"\[\s*%s,\s*%s,\s*%s\s*\]" % (num, num, num)
    poses = {"wide": [], "tall": []}
    for m in re.finditer(r"(wide|tall):\s*\{\s*fov:\s*%s,\s*pos:\s*%s,\s*look:\s*%s" % (num, vec, vec), src):
        g = [float(x) for x in m.groups()[1:]]
        poses[m.group(1)].append((g[0], g[1:4], g[4:7]))
    tail = src.split("INTRO_FROM", 1)[1][:200]   # its declaration: { wide: [x, y, z], tall: [x, y, z] }
    intro = {k: [float(x), float(y), float(z)] for k, x, y, z in re.findall(r"(wide|tall):\s*%s" % vec, tail)}
    assert len(poses["wide"]) >= 6 and len(poses["wide"]) == len(poses["tall"]) and len(intro) == 2, (poses, intro)
    cams = []
    lerp = lambda p, q, t: [p[i] + (q[i] - p[i]) * t for i in range(3)]
    for shape, aspect in (("wide", 2.0), ("tall", 0.85)):
        P = poses[shape]
        for fov, pos, look in P:
            cams.append((fov, pos, look, aspect))
        for i in range(len(P)):
            for j in range(i + 1, len(P)):
                (f0, p0, l0), (f1, p1, l1) = P[i], P[j]
                d = math.dist(p0, p1)
                for t in (0.25, 0.5, 0.75):
                    p = lerp(p0, p1, t); p[1] += math.sin(math.pi * t) * min(0.14, d * 0.06)
                    cams.append((f0 + (f1 - f0) * t, p, lerp(l0, l1, t), aspect))
        f0, p0, l0 = P[0]
        for t in (0.0, 0.35, 0.7):
            cams.append((f0, lerp(intro[shape], p0, t), l0, aspect))
    out = []
    for fov, p, l, aspect in cams:   # three.js (x, y up, z toward the viewer) -> Blender (x, -z, y)
        pos = np.array([p[0], -p[2], p[1]]); look = np.array([l[0], -l[2], l[1]])
        fwd = look - pos; fwd /= np.linalg.norm(fwd)
        right = np.cross(fwd, [0, 0, 1]); right /= np.linalg.norm(right)
        up = np.cross(right, fwd)
        tv = math.tan(math.radians(fov) / 2) * 1.35           # framing zoom-out (fitFor) and parallax
        out.append((pos, fwd, right, up, tv * aspect * 1.15, tv))  # + the film offset that shifts the frame
    return out

def in_frustum(cam, pts):
    pos, fwd, right, up, th, tv = cam
    v = pts - pos; z = v @ fwd
    zc = np.maximum(z, 1e-6)
    return (z > 0.02) & (np.abs(v @ right) <= th * zc) & (np.abs(v @ up) <= tv * zc)

def grid_cut(me):
    """Cut faces larger than a grid cell on world-aligned planes GRID apart (coplanar pieces are merged again later)."""
    bm = bmesh.new(); bm.from_mesh(me)
    cut = False
    for ax in range(3):
        lo = min(v.co[ax] for v in bm.verts); hi = max(v.co[ax] for v in bm.verts)
        for k in range(math.floor(lo / GRID) + 1, math.ceil(hi / GRID)):
            c = k * GRID
            big = [f for f in bm.faces if f.calc_area() > 2 * GRID * GRID
                   and min(v.co[ax] for v in f.verts) < c - 1e-5 and max(v.co[ax] for v in f.verts) > c + 1e-5]
            if not big: continue
            geom = big + list({e for f in big for e in f.edges}) + list({v for f in big for v in f.verts})
            co = Vector((0, 0, 0)); co[ax] = c; no = Vector((0, 0, 0)); no[ax] = 1
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
            cut = True
    bm.to_mesh(me); bm.free()
    return cut

def seen_faces(me, occlude, dg):
    F = len(me.polygons)
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    cen = np.empty(F * 3); me.polygons.foreach_get("center", cen); cen = cen.reshape(-1, 3)
    nor = np.empty(F * 3); me.polygons.foreach_get("normal", nor); nor = nor.reshape(-1, 3)
    ls = np.empty(F, dtype=np.int64); me.polygons.foreach_get("loop_start", ls)
    lt = np.empty(F, dtype=np.int64); me.polygons.foreach_get("loop_total", lt)
    lv = np.empty(len(me.loops), dtype=np.int64); me.loops.foreach_get("vertex_index", lv)
    le = np.empty(len(me.loops), dtype=np.int64); me.loops.foreach_get("edge_index", le)
    # an open surface (a plane, a leaf) shows its back too: only closed meshes may drop back faces
    open_mesh = bool((np.bincount(le, minlength=len(me.edges)) == 1).any())
    order = np.argsort(ls); starts = ls[order]   # each face's loops are contiguous: one segment per face
    vis = np.zeros((F, len(CAMS)), dtype=bool)
    for ci, cam in enumerate(CAMS):
        d = ((cam[0] - cen) * nor).sum(1)
        facing = (np.abs(d) > 1e-7) if open_mesh else (d > 1e-7)
        anyv = np.empty(F, dtype=bool)
        anyv[order] = np.logical_or.reduceat(in_frustum(cam, co)[lv], starts)
        vis[:, ci] = facing & (anyv | in_frustum(cam, cen))
    seen = vis.any(1)
    if occlude:   # ray-cast from the face (centre and corners pulled in) toward each camera that could see it
        for fi in np.nonzero(seen)[0]:
            n = Vector(nor[fi]); c = Vector(cen[fi])
            vs = [Vector(co[lv[li]]) for li in range(ls[fi], ls[fi] + lt[fi])]
            samples = [c] + [c + (v - c) * 0.8 for v in vs]
            hit_free = False
            for ci in np.nonzero(vis[fi])[0][:48]:
                cp = Vector(CAMS[ci][0])
                for s in samples:
                    o = s + n * 0.002; dv = cp - o; dist = dv.length
                    if not scene.ray_cast(dg, o, dv / dist, distance=dist)[0]:
                        hit_free = True; break
                if hit_free: break
            seen[fi] = hit_free
    return seen

def split_part(n, keep):
    """Copy of object n holding only the faces where keep is True (the rest deleted), coplanar pieces merged."""
    me = n.data.copy()
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f, k in zip(bm.faces, keep) if not k], context="FACES")
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(0.5), verts=bm.verts[:], edges=bm.edges[:],
                             delimit={"NORMAL"})
    bm.to_mesh(me); bm.free()
    return me

if CULL:
    CAMS = site_cameras()
    log("cameras", len(CAMS), "(stops, flights between them, intro; wide and tall)")
    was_cut = {n.name for n in lows if grid_cut(n.data)}
    bpy.context.view_layer.update()
    _dgv = bpy.context.evaluated_depsgraph_get()
    tot = far_area = 0.0
    for n in list(lows):
        src_name = n.name[4:]
        seen = seen_faces(n.data, src_name in OCCLUDE, _dgv)
        areas = np.empty(len(n.data.polygons)); n.data.polygons.foreach_get("area", areas)
        tot += areas.sum(); far_area += areas[~seen].sum()
        if seen.all():
            if n.name in was_cut:   # merge the grid pieces again
                old = n.data; n.data = split_part(n, seen); bpy.data.meshes.remove(old)
            continue
        far_me = split_part(n, ~seen)
        if seen.any():
            old = n.data; n.data = split_part(n, seen); bpy.data.meshes.remove(old)
        else:
            lows.remove(n); bpy.data.objects.remove(n)
        f = bpy.data.objects.new("low_" + src_name + "~far", far_me)
        col.objects.link(f); lows.append(f)
    log("culled: %.1f of %.1f m2 unseen (%.0f%%)" % (far_area, tot, 100 * far_area / max(tot, 1e-9)))
    for n in lows:
        if n.name.endswith("~far") or n.name[4:] in OCCLUDE or n.name[4:] in FLOOR or n.name[4:].startswith(("Wall_", "Slat_Wall", "Desk_Top")):
            areas = np.empty(len(n.data.polygons)); n.data.polygons.foreach_get("area", areas)
            if areas.sum() > 0.2: log("  %-28s %6.2f m2  %5d faces" % (n.name[4:], areas.sum(), len(n.data.polygons)))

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
    if UNFOLD.match(n.name[4:]):   # open strips (each slat: side, bevels, front, bevels, side) unfold flat, one island each
        bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.002)
    else:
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
# wider gaps than before (0.0006), so mipmaps at a slant mix less of the neighbours; FRACTION margins halve coverage with ~1k thin islands
bpy.ops.uv.pack_islands(rotate=True, margin_method="SCALED", margin=0.001, shape_method="CONCAVE")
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
    if not re.match(r"(Kb_Keycaps|Kb_Knob|Lap_Keys|Lap_Trackpad|Ctrl_Body|Mouse_Body|Bar_Sleeve|Pencil_Body|Pad_Body|Desk_Top|PenCup_Shell|Pen_BicA_Cap|Pen_Pencil_Body|Mon_Housing|Mon_Column|Mon_Base_Disc|Lap_Base|Lap_Lid|Stand_Side_L|Floor|Rug|Wall_Left|Slat_Wall_Slats|Slat_Wall_Felt|Diamond_Wall_Pieces|Sign_Plate|Shelf_Board|Book_A_Cover)", name): continue
    a3 = au = 0.0
    for f in _bm.faces[i0:i1]:
        a3 += f.calc_area()
        pts = [l[_uv].uv for l in f.loops]
        au += abs(sum(pts[i].x * pts[(i + 1) % len(pts)].y - pts[(i + 1) % len(pts)].x * pts[i].y for i in range(len(pts)))) / 2
    if au > 0: log("DENS %-14s %.2f mm/px  (%d tris)" % (name, 1000 * math.sqrt(a3 / au) / a.size, i1 - i0))
_bm.free()
if a.dry:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(a.out, a.group + "_dry.blend"), copy=True)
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
img.save_render(png, scene=scene)   # tone-mapped, not denoised: kept to compare against
log("wrote", png)
if not a.albedo:
    import subprocess

    def save_exr(im, path):
        im.filepath_raw = path; im.file_format = "OPEN_EXR"; im.save()   # raw float buffer, linear

    raw = png.replace(".png", "_raw.exr"); save_exr(img, raw)
    log("raw", raw, "tagged", img.colorspace_settings.name)
    # guides for the denoiser: the same bake setup, few samples (the colour and normal passes converge fast)
    scene.cycles.samples = 16
    guides = {}
    for kind in ("albedo", "normal"):
        g = bpy.data.images.new("%s_%s" % (a.group, kind), a.size, a.size, alpha=False, float_buffer=True)
        g.colorspace_settings.name = "Non-Color" if kind == "normal" else "Linear Rec.709"   # reflectance, linear
        tex.image = g; nt.nodes.active = tex
        if kind == "albedo":   # diffuse + glossy colour, like Cycles' own denoising albedo (metals are black in diffuse)
            acc = np.zeros(a.size * a.size * 4, dtype=np.float32); buf = np.empty_like(acc)
            for t in ("DIFFUSE", "GLOSSY", "TRANSMISSION"):
                bpy.ops.object.bake(type=t, pass_filter={"COLOR"}); g.pixels.foreach_get(buf); acc += buf
            np.clip(acc, 0.0, 1.0, out=acc); acc[3::4] = 1.0
            g.pixels.foreach_set(acc)
        else:
            b.normal_space = "OBJECT"   # the low mesh is in world space, so object space is world space
            bpy.ops.object.bake(type="NORMAL")
            buf = np.empty(a.size * a.size * 4, dtype=np.float32); g.pixels.foreach_get(buf)
            buf[0::4] = buf[0::4] * 2 - 1; buf[1::4] = buf[1::4] * 2 - 1; buf[2::4] = buf[2::4] * 2 - 1
            g.pixels.foreach_set(buf)   # OIDN wants normals in [-1, 1]
        guides[kind] = png.replace(".png", "_%s.exr" % kind); save_exr(g, guides[kind])
        log("guide", kind, guides[kind])
    tex.image = img
    scene.cycles.samples = a.samples
    vs = scene.view_settings
    dn = png.replace(".png", "_dn.png")
    subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python",
                    os.path.join(os.path.dirname(os.path.abspath(__file__)), "denoise.py"), "--", raw, dn,
                    "--albedo", guides["albedo"], "--normal", guides["normal"], "--view", vs.view_transform,
                    "--look", vs.look, "--exposure", str(vs.exposure), "--gamma", str(vs.gamma)],
                   check=True, stdout=subprocess.DEVNULL)
    log("denoised", dn, "(guided, %s)" % vs.view_transform)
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
