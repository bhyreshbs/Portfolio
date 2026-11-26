"""Denoise a baked atlas PNG with Blender's compositor (OIDN).
  blender.exe -b --factory-startup --python scripts/assets/denoise.py -- in.png out.png
The atlas is already tone-mapped, so the view transform is Standard here (no second AgX)."""
import bpy, sys, os
src, dst = [os.path.abspath(x) for x in sys.argv[sys.argv.index("--") + 1:][:2]]
img = bpy.data.images.load(src); img.colorspace_settings.name = "sRGB"
w, h = img.size
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
sc.view_settings.view_transform = "Standard"; sc.view_settings.look = "None"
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
try:
    dn.inputs["Prefilter"].default_value = "Accurate"
except Exception: pass
tree.links.new(ni.outputs["Image"], dn.inputs["Image"])
if hasattr(sc, "compositing_node_group"):
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    go = tree.nodes.new("NodeGroupOutput"); tree.links.new(dn.outputs["Image"], go.inputs[0])
else:
    co = tree.nodes.new("CompositorNodeComposite"); tree.links.new(dn.outputs["Image"], co.inputs["Image"])
bpy.ops.render.render(write_still=True)
print("DENOISE| wrote", dst, os.path.getsize(dst) // 1024, "KB")
