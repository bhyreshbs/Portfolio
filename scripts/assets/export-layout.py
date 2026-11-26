"""Write the poses the site needs for the parts that move or show live content.

  blender.exe -b assets-src/blender/workbench/workbench.blend --python scripts/assets/export-layout.py -- assets-src/bake/layout.json

Everything is converted from Blender (x right, y toward the wall, z up) to glTF / three.js
(x right, y up, z toward the viewer): (x, y, z) -> (x, z, -y).
"""
import bpy, json, sys, math
from mathutils import Vector, Matrix

out = sys.argv[sys.argv.index("--") + 1]
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
Ci = C.inverted()

def g(v):  # point / vector to glTF
    return [round(x, 5) for x in (C @ Vector((v[0], v[1], v[2], 1.0))).to_3d()]

def gdir(v):
    return [round(x, 5) for x in (C.to_3x3() @ Vector(v))]

def pose(m):
    """Blender world matrix -> glTF position + quaternion (x, y, z, w)."""
    mg = C @ m @ Ci
    loc, rot, _ = mg.decompose()
    return {"position": [round(x, 5) for x in loc], "quaternion": [round(rot.x, 6), round(rot.y, 6), round(rot.z, 6), round(rot.w, 6)]}

dg = bpy.context.evaluated_depsgraph_get()
def verts(o):
    e = o.evaluated_get(dg); me = e.to_mesh()
    vs = [o.matrix_world @ v.co for v in me.vertices]; e.to_mesh_clear(); return vs

def screen_frame(name, up_hint=None, face_up=False):
    """Centre, size and axes of a flat screen mesh (world space)."""
    vs = verts(bpy.data.objects[name])
    c = sum(vs, Vector()) / len(vs)
    # normal from the mesh's first face
    o = bpy.data.objects[name]; me = o.data
    n = (o.matrix_world.to_3x3() @ me.polygons[0].normal).normalized()
    if face_up and n.z < 0: n = -n  # the tablet lies face up
    up = (up_hint - n * up_hint.dot(n)).normalized() if up_hint is not None else None
    if up is None:
        # most vertical in-plane direction
        up = (Vector((0, 0, 1)) - n * n.z)
        if up.length < 1e-3: up = Vector((0, 1, 0)) - n * n.y
        up.normalize()
    right = up.cross(n).normalized()
    ws = [(v - c).dot(right) for v in vs]; hs = [(v - c).dot(up) for v in vs]
    return {"center": g(c), "right": gdir(right), "up": gdir(up), "normal": gdir(n),
            "width": round(max(ws) - min(ws), 5), "height": round(max(hs) - min(hs), 5)}

res = {}

# monitor + laptop screens (their meshes already carry UVs; this is for aspect and camera framing)
res["monitorScreen"] = screen_frame("Screen")
res["laptopScreen"] = screen_frame("Laptop_Screen")

# tablet display: its "up" points at the pen-magnet edge (the top in landscape)
disp = bpy.data.objects["Pad_Display"]; mag = bpy.data.objects["Pen_Magnet_Zone"]
dc = sum(verts(disp), Vector()) / len(verts(disp)); mc = sum(verts(mag), Vector()) / len(verts(mag))
res["tabletScreen"] = screen_frame("Pad_Display", up_hint=(mc - dc), face_up=True)
res["tabletBody"] = pose(bpy.data.objects["Tablet_Root"].matrix_world)

# polaroid card: the root is the pivot (card bottom centre); the card mesh is exported in its frame
root = bpy.data.objects["Polaroid_Card_Root"]
res["cardRoot"] = pose(root.matrix_world)
cv = verts(bpy.data.objects["Polaroid_Card"])
res["card"] = {"center": g(sum(cv, Vector()) / len(cv)), "width": 0.088, "height": 0.107}

# stylus: the Pencil_Body object's world position, for the rest pose (axis frame is computed by bake.py)
pv = verts(bpy.data.objects["Pencil_Body"])
res["stylusCenter"] = g(sum(pv, Vector()) / len(pv))

# useful anchors for the camera
for n in ("Place_Monitor", "Place_Laptop", "Place_Keyboard", "Place_Mouse", "Place_Controller", "Place_Headphones", "Place_PenStand", "Place_Tablet", "Place_Polaroid"):
    o = bpy.data.objects.get(n)
    if o: res["anchor_" + n] = g(o.matrix_world.translation)
cam = bpy.data.objects["Cam_Reference"]
res["camReference"] = {"position": g(cam.matrix_world.translation), "lens": cam.data.lens,
                       "forward": gdir(-(cam.matrix_world.to_3x3() @ Vector((0, 0, 1))))}
dtop = [v for v in verts(bpy.data.objects["Desk_Top"])]
res["desk"] = {"min": g(Vector((min(v.x for v in dtop), min(v.y for v in dtop), min(v.z for v in dtop)))),
               "max": g(Vector((max(v.x for v in dtop), max(v.y for v in dtop), max(v.z for v in dtop))))}
json.dump(res, open(out, "w"), indent=1)
print("LAYOUT| wrote", out)
for k, v in res.items():
    print("LAYOUT|", k, json.dumps(v)[:240])
