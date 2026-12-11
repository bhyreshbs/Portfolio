"""Denoise a baked atlas with Blender's compositor (OIDN), guided by albedo and normal bakes.
  blender.exe -b --factory-startup --python scripts/assets/denoise.py -- raw.exr out.png \
      [--albedo a.exr] [--normal n.exr] [--view AgX] [--look None] [--exposure 0] [--gamma 1]
raw.exr is the linear COMBINED bake; the view transform (the bake scene's) is applied once, when
the PNG is written, with dither so the 8-bit gradients on walls and floor do not band.
An already tone-mapped PNG in (old bakes) is denoised as before: Standard view, no guides."""
import bpy, sys, os, argparse
p = argparse.ArgumentParser()
p.add_argument("src"); p.add_argument("dst")
p.add_argument("--albedo"); p.add_argument("--normal")
p.add_argument("--view", default="Standard"); p.add_argument("--look", default="None")
p.add_argument("--exposure", type=float, default=0.0); p.add_argument("--gamma", type=float, default=1.0)
a = p.parse_args(sys.argv[sys.argv.index("--") + 1:])
src, dst = os.path.abspath(a.src), os.path.abspath(a.dst)
hdr = src.lower().endswith(".exr")

def load(path, space=None):
    im = bpy.data.images.load(os.path.abspath(path))
    if space: im.colorspace_settings.name = space
    return im

# the EXRs keep the colour space tag the bake image had (bake.py logs it): read them as tagged, so the
# atlas tone matches the undenoised <group>_<theme>.png exactly
img = load(src, None if hdr else "sRGB")
w, h = img.size
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
vs = sc.view_settings
vs.view_transform = a.view if hdr else "Standard"
vs.look = a.look if hdr else "None"
vs.exposure, vs.gamma = (a.exposure, a.gamma) if hdr else (0.0, 1.0)
sc.render.dither_intensity = 1.0
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_depth = "8"
sc.render.filepath = dst
if hasattr(sc, "compositing_node_group"):
    tree = bpy.data.node_groups.new("dn", "CompositorNodeTree")
    sc.compositing_node_group = tree
else:
    sc.use_nodes = True; tree = sc.node_tree
for n in list(tree.nodes): tree.nodes.remove(n)
ni = tree.nodes.new("CompositorNodeImage"); ni.image = img
dn = tree.nodes.new("CompositorNodeDenoise")

def setin(name, value):
    try:
        dn.inputs[name].default_value = value
    except Exception:
        try: setattr(dn, name.lower(), value.upper() if isinstance(value, str) else value)
        except Exception: print("DENOISE| no", name)

setin("Prefilter", "Accurate")   # the guides are denoised too, so their noise does not print into the atlas
setin("Quality", "High")
setin("HDR", hdr)
tree.links.new(ni.outputs["Image"], dn.inputs["Image"])
for key, path in (("Albedo", a.albedo), ("Normal", a.normal)):
    if path:
        g = tree.nodes.new("CompositorNodeImage"); g.image = load(path, "Non-Color" if key == "Normal" else None)
        tree.links.new(g.outputs["Image"], dn.inputs[key])
if hasattr(sc, "compositing_node_group"):
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    go = tree.nodes.new("NodeGroupOutput"); tree.links.new(dn.outputs["Image"], go.inputs[0])
else:
    co = tree.nodes.new("CompositorNodeComposite"); tree.links.new(dn.outputs["Image"], co.inputs["Image"])
bpy.ops.render.render(write_still=True)
print("DENOISE| wrote", dst, os.path.getsize(dst) // 1024, "KB", "guided" if a.albedo else "", vs.view_transform)
