"""Room upgrade (2026-12): deep olive limewash on the plaster walls, replacing the old blotchy grey cement shader.

  blender.exe -b assets-src/blender/workbench/workbench.blend --python scripts/assets/room-plaster.py

Run after room-walls.py. Idempotent: rebuilds the node trees of Room_Wall_Back, Room_Wall_Left and Skirting_Paint,
then saves (only when run headless; in a live Blender it changes the open file in memory and leaves saving to you).

Limewash (Roman-clay style) is a smooth mineral finish brushed on in criss-cross strokes, so it is never flat:
  - soft clouds about half a metre across, where the coat is thicker or thinner;
  - criss-cross brush strokes at +/-45 degrees, long and narrow, layered over each other;
  - a faint fine mottle inside the strokes;
  - thinner, drier patches read lighter and chalkier (greyer), thicker ones darker and greener;
  - matte overall, with a soft burnished sheen where the trowel pressed it (lower roughness in the clouds);
  - only a whisper of relief: no pores, cracks or sand, so the wall reads smooth and plastered.
Colour-drenched skirting: the skirting is painted the wall's olive in satin, a shade darker, as decorators do.
Pattern coordinates are world-space and on the wall plane, so the back and side walls meet without a seam."""
import bpy, math

def srgb(r, g, b):
    def lin(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), 1.0)

OLIVE_DARK = srgb(37, 45, 29)      # thick, wet-looking coat
OLIVE_MID = srgb(57, 67, 44)       # the wall's body colour
OLIVE_CHALK = srgb(79, 87, 68)     # thin, dry, chalky patches (greyer)
SKIRTING = srgb(32, 39, 25)        # satin olive, a shade darker than the wall

WALLS = {"Room_Wall_Back": "x", "Room_Wall_Left": "y"}   # material -> world axis running along the wall


def log(*a):
    print("[room-plaster]", *a)


def noise(N, vec, scale, detail, rough, w=0.0, loc=(0, 0)):
    n = N.new("ShaderNodeTexNoise"); n.location = loc
    n.noise_dimensions = "4D"
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    n.inputs["Roughness"].default_value = rough
    n.inputs["W"].default_value = w
    return n, vec


def map_range(N, L, src, a, b, lo=0.0, hi=1.0, loc=(0, 0)):
    m = N.new("ShaderNodeMapRange"); m.location = loc
    m.clamp = True
    m.inputs[1].default_value, m.inputs[2].default_value = a, b
    m.inputs[3].default_value, m.inputs[4].default_value = lo, hi
    L.new(src, m.inputs[0])
    return m.outputs[0]


def math_node(N, L, op, a, b=None, c=None, loc=(0, 0)):
    m = N.new("ShaderNodeMath"); m.operation = op; m.location = loc
    for i, v in enumerate((a, b, c)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            m.inputs[i].default_value = v
        else:
            L.new(v, m.inputs[i])
    return m.outputs[0]


def limewash(mat_name, along):
    m = bpy.data.materials[mat_name]
    nt = m.node_tree; N, L = nt.nodes, nt.links
    N.clear()
    out = N.new("ShaderNodeOutputMaterial"); out.location = (1500, 0)
    b = N.new("ShaderNodeBsdfPrincipled"); b.location = (1200, 0)
    L.new(b.outputs[0], out.inputs["Surface"])

    # the wall plane: u along the wall, v up
    geo = N.new("ShaderNodeNewGeometry"); geo.location = (-1600, 0)
    sep = N.new("ShaderNodeSeparateXYZ"); sep.location = (-1400, 0)
    L.new(geo.outputs["Position"], sep.inputs[0])
    uv = N.new("ShaderNodeCombineXYZ"); uv.location = (-1200, 0)
    L.new(sep.outputs["X" if along == "x" else "Y"], uv.inputs[0])
    L.new(sep.outputs["Z"], uv.inputs[1])
    vec = uv.outputs[0]

    # soft clouds (~0.5 m): coat thickness
    n, _ = noise(N, vec, 1.1, 3.0, 0.55, 0.3, (-900, 300)); L.new(vec, n.inputs["Vector"])
    clouds = map_range(N, L, n.outputs[0], 0.32, 0.68, loc=(-700, 300))

    # criss-cross strokes: rotate the plane, then squash one axis so the noise stretches into long strokes
    strokes = []
    for k, ang in enumerate((45.0, -45.0)):
        rot = N.new("ShaderNodeMapping"); rot.location = (-1000, -150 - 300 * k)
        rot.inputs["Rotation"].default_value = (0, 0, math.radians(ang))
        L.new(vec, rot.inputs["Vector"])
        sq = N.new("ShaderNodeMapping"); sq.location = (-850, -150 - 300 * k)
        sq.inputs["Scale"].default_value = (1.0, 6.5, 1.0)
        L.new(rot.outputs[0], sq.inputs["Vector"])
        n, _ = noise(N, None, 2.4, 4.0, 0.5, 1.7 + 2.9 * k, (-650, -150 - 300 * k)); L.new(sq.outputs[0], n.inputs["Vector"])
        strokes.append(map_range(N, L, n.outputs[0], 0.36, 0.64, loc=(-450, -150 - 300 * k)))
    stroke = math_node(N, L, "ADD", strokes[0], strokes[1], loc=(-250, -300))
    stroke = math_node(N, L, "MULTIPLY", stroke, 0.5, loc=(-100, -300))

    # faint fine mottle (a few cm), kept weak so the bake does not turn it into grain
    n, _ = noise(N, vec, 22.0, 2.0, 0.5, 5.1, (-650, -800)); L.new(vec, n.inputs["Vector"])
    fine = map_range(N, L, n.outputs[0], 0.4, 0.6, loc=(-450, -800))

    # tone = 0.50 clouds + 0.38 strokes + 0.12 mottle (mean ~0.5)
    t = math_node(N, L, "MULTIPLY", clouds, 0.50, loc=(-250, 300))
    t = math_node(N, L, "MULTIPLY_ADD", stroke, 0.38, t, loc=(50, 0))
    t = math_node(N, L, "MULTIPLY_ADD", fine, 0.12, t, loc=(250, 0))

    ramp = N.new("ShaderNodeValToRGB"); ramp.location = (500, 100)
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.12, OLIVE_DARK
    els[1].position, els[1].color = 0.88, OLIVE_CHALK
    mid = els.new(0.5); mid.color = OLIVE_MID
    ramp.color_ramp.interpolation = "EASE"
    L.new(t, ramp.inputs[0])
    L.new(ramp.outputs[0], b.inputs["Base Color"])

    # matte, with a soft burnished sheen where the coat is thick (dark clouds)
    rough = map_range(N, L, clouds, 0.0, 1.0, 0.70, 0.90, loc=(500, -200))
    L.new(rough, b.inputs["Roughness"])
    b.inputs["Specular IOR Level"].default_value = 0.35

    # a whisper of relief from the strokes: smooth, not porous
    bump = N.new("ShaderNodeBump"); bump.location = (900, -300)
    bump.inputs["Strength"].default_value = 0.05
    bump.inputs["Distance"].default_value = 0.0005
    L.new(t, bump.inputs["Height"])
    L.new(bump.outputs[0], b.inputs["Normal"])
    log(mat_name, "-> olive limewash (along", along + ")")


def skirting():
    m = bpy.data.materials["Skirting_Paint"]
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = SKIRTING
    b.inputs["Roughness"].default_value = 0.38
    b.inputs["Specular IOR Level"].default_value = 0.45
    log("Skirting_Paint -> satin olive")


for name, axis in WALLS.items():
    limewash(name, axis)
skirting()

# drop the old cement textures once nothing uses them
for img in list(bpy.data.images):
    if img.name.startswith("plaster_grey_04") and img.users == 0:
        log("removed unused image", img.name)
        bpy.data.images.remove(img)

if bpy.app.background:
    bpy.ops.wm.save_mainfile()
    log("saved", bpy.data.filepath)
