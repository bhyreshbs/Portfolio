"""Daylight for the light theme: the overrides bake.py applies after theme_switch.set_theme('light').

Not run on its own. bake.py runs it for `--theme light` (workbench.blend itself is never saved), so the dark bake
and the .blend stay exactly as they are. The text block theme_switch.py in the .blend still holds the first light
theme (cream walls, a window and a bounce light), made before the room upgrade; this script re-does it for the room
as it is now: limewash walls, the slat wall, the LED bars, the logo sign.

  Day          One big soft window light at the open front left (the room has no front wall: the camera sits there),
               a weaker bounce from the right, and a dim neutral sky for the fill. Neutral daylight (6500 K): warm lights
               tinted every white peach and the oak orange.
  Walls        The olive limewash goes pale sage-cream; the ramp keeps its three stops, so the plaster keeps its
               mottling, only brighter.
  Night lights Everything that glows at night is off: the LED bars (body and diffusers), the cove, the picture light,
               the monitor's bar. Their lights live in Lights_Dark, which set_theme hides.
  Screens      Stay on, a little dimmer against the daylight.
  Matte        The black satin finishes (logo sign, speaker, frame) mirrored the big window and baked mid grey;
               by day they are rougher with less specular, so black reads black.
  Tone map     Khronos PBR Neutral (denoise.py applies the scene view settings): a base colour shows as itself,
               where AgX lifted the blacks to grey and washed the plant and the art out.

Every number is absolute (run twice, same result). Tune here, then re-bake: bake.py --theme light.
"""
import bpy, math
from mathutils import Vector

# ---- numbers to tune ---------------------------------------------------------------------------------------------
WALL_RAMP = (("#C4C7AE", 0.12), ("#D4D5C0", 0.50), ("#E1E0CF", 0.88))   # sRGB hex at each ramp position
WINDOW = dict(loc=(-0.9, -1.6, 1.5), aim=(0.7, 0.0, 0.2), size=(2.2, 1.5), watts=900.0, kelvin=6500)
BOUNCE = dict(loc=(2.4, -2.0, 1.0), aim=(0.7, 0.1, 0.3), size=3.0, watts=100.0, kelvin=6000)
SKY = dict(color=(0.78, 0.80, 0.82), strength=0.3)
# the tone map (denoise.py applies it): PBR Neutral shows a base colour as itself, so black steel stays black and
# the oak keeps its colour; AgX (the night look) lifts dark tones and greys them out next to sunlit walls
VIEW = dict(transform="Khronos PBR Neutral", look="None", exposure=-1.0)
# satin finishes mirror the bright window and read grey by day: the dark pieces get the matte finish they would
# have as real products (powder-coated steel, vinyl-wrapped MDF, open-pore stained oak). {material: (roughness, specular level)}
MATTE = dict(Sign_Black_Steel=(0.8, 0.12), Speaker_Cabinet=(0.78, 0.15), Frame_Black_Oak=(None, 0.18))
SCREEN_GLOW = dict(Screen_Wallpaper=0.8, Laptop_Screen_Mat=0.6)
NIGHT_EMITTERS = ("Bar_LED", "LED_Bar_Opal", "LED_Diffuser", "PictureLight_Diffuser")
# -------------------------------------------------------------------------------------------------------------------


def _lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1.0,)


def _kelvin(k):
    t = k / 100.0
    r = 1.0 if t <= 66 else max(0, min(1, 1.292936 * ((t - 60) ** -0.1332047592)))
    g = max(0, min(1, 0.39008157 * math.log(t) - 0.63184144)) if t <= 66 else max(0, min(1, 1.129890 * ((t - 60) ** -0.0755148492)))
    b = 1.0 if t >= 66 else (0 if t <= 19 else max(0, min(1, 0.543206789 * math.log(t - 10) - 1.19625408)))
    return (r ** 2.2, g ** 2.2, b ** 2.2)


def _principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def _aim(o, target):
    o.rotation_euler = (Vector(target) - Vector(o.location)).to_track_quat("-Z", "Y").to_euler()


# walls: the same three-stop ramp, brighter
for name in ("Room_Wall_Back", "Room_Wall_Left"):
    m = bpy.data.materials.get(name)
    if not m:
        continue
    ramp = next(n for n in m.node_tree.nodes if n.type == "VALTORGB").color_ramp
    for el, (hx, pos) in zip(ramp.elements, WALL_RAMP):
        el.position = pos
        el.color = _lin(hx)

# everything that glows at night: off
for name in NIGHT_EMITTERS:
    m = bpy.data.materials.get(name)
    if m and m.use_nodes:
        _principled(m).inputs["Emission Strength"].default_value = 0.0
for name, v in SCREEN_GLOW.items():
    m = bpy.data.materials.get(name)
    if m and m.use_nodes:
        _principled(m).inputs["Emission Strength"].default_value = v

# the day lights (made by set_theme if they were missing): set absolutely
for name, cfg in (("Day_Window", WINDOW), ("Day_Bounce", BOUNCE)):
    o = bpy.data.objects[name]
    d = o.data
    if d.type == "AREA" and "size" in cfg:
        if d.shape == "RECTANGLE":
            d.size, d.size_y = cfg["size"] if isinstance(cfg["size"], tuple) else (cfg["size"], cfg["size"])
        else:
            d.size = cfg["size"] if not isinstance(cfg["size"], tuple) else cfg["size"][0]
    d.energy = cfg["watts"]
    d.color = _kelvin(cfg["kelvin"])
    o.location = cfg["loc"]
    _aim(o, cfg["aim"])
    o.hide_render = False
    o.hide_viewport = False

# the sky
bg = next(n for n in bpy.context.scene.world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = (*SKY["color"], 1.0)
bg.inputs[1].default_value = SKY["strength"]

# matte dark finishes
for name, (rough, spec) in MATTE.items():
    m = bpy.data.materials.get(name)
    if not (m and m.use_nodes):
        continue
    p = _principled(m)
    if rough is not None and not p.inputs["Roughness"].is_linked:
        p.inputs["Roughness"].default_value = rough
    p.inputs["Specular IOR Level"].default_value = spec

# the tone map
vs = bpy.context.scene.view_settings
vs.view_transform = VIEW["transform"]
vs.look = VIEW["look"]
vs.exposure = VIEW["exposure"]

log("daylight set: window %.0f W, bounce %.0f W, sky %.2f, view %s %s %+.2f" % (WINDOW["watts"], BOUNCE["watts"], SKY["strength"], vs.view_transform, vs.look, vs.exposure))
