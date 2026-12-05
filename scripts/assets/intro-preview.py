"""Low-sample review captures of intro.blend (viewport quality, OptiX 24 spp, 960x540 JPEG). Never saves the .blend.

These are the "viewport captures" shown for review after each part; they are not final renders.

  blender.exe -b assets-src/blender/intro/intro.blend --python scripts/assets/intro-preview.py -- <outdir> [view ...]
  python scripts/assets/intro-sheet.py <outdir> <view ...>      # contact sheet <outdir>/sheet.jpg (local Python + Pillow)

Use a git-ignored outdir such as scratch/intro-preview/<run>. With no view names every view is captured.
Views can set Door_Ctrl props (open, lock_turn, handle), Intro_Lights_Ctrl props (downlights, footlights,
picture_lights), 'char_rot' (turns Char_Root about z from facing the door) and 'fill': a temporary area light above
the camera, for the room side, which has no lighting of its own until part 10, and for close-ups.
Add views for new parts to VIEWS.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

# name: (camera position, look-at, vertical fov in degrees, exposure, overrides); Blender coordinates, z up
VIEWS = {
    # part 01: room shell and hallway
    'door_down_passage': ((0.72, -3.70, 0.85), (0.72, -9.85, 0.55), 34, 0, {}),
    'far_end_to_door':   ((1.05, -9.45, 0.85), (0.72, -3.85, 0.55), 34, 0, {}),
    'stub_corner':       ((1.30, -8.0, 0.85), (-1.9, -9.3, 0.35), 40, 0, {}),
    'room_corner':       ((2.75, 0.05, 1.70), (0.9, -3.5, 0.3), 40, 2.5, {}),
    'frame_closeup':     ((0.80, -5.15, 0.85), (0.02, -5.0, 0.80), 34, 0, {}),
    'ceiling':           ((0.72, -4.2, 0.6), (0.72, -7.5, 1.65), 38, 0, {}),
    'downlight':         ((0.95, -5.45, 1.05), (0.72, -6.1, 1.85), 28, 0, {}),
    'footlight':         ((0.55, -5.75, -0.30), (1.42, -6.35, -0.45), 30, 0, {}),
    'doormat_switch':    ((0.35, -5.40, 0.60), (1.05, -3.95, -0.20), 42, 0, {}),
    # part 02: door, lock, handle, closer
    'door_passage':      ((0.80, -5.60, 0.85), (0.72, -3.85, 0.40), 40, 0, {}),
    'grain_closeup':     ((0.98, -4.15, 0.30), (0.95, -3.56, 0.22), 22, 0, {}),
    'architrave_sill':   ((0.35, -4.40, -0.40), (0.95, -3.85, -0.70), 34, 0, {}),
    'lock_handle':       ((0.88, -4.30, 0.56), (1.15, -3.56, 0.385), 24, 0, {}),
    'lock_turned':       ((0.88, -4.30, 0.56), (1.15, -3.56, 0.385), 24, 0, {'lock_turn': 1, 'handle': 1}),
    'half_open':         ((0.50, -5.30, 0.90), (0.80, -3.40, 0.45), 40, 0, {'open': 0.45, 'lock_turn': 1}),
    'door_edge':         ((1.22, -3.95, 0.42), (0.95, -3.05, 0.36), 32, 0, {'open': 0.32}),
    'strike':            ((0.92, -3.22, 0.42), (1.236, -3.535, 0.38), 30, 1.5, {'open': 0.6, 'lock_turn': 1}),
    'room_side':         ((1.25, -2.30, 1.00), (0.55, -3.50, 0.80), 52, 0, {'fill': 1}),
    'hinges_closer':     ((0.75, -2.85, 1.10), (0.25, -3.48, 1.20), 44, 0, {'fill': 1}),
    'closer_open':       ((-0.45, -2.55, 1.15), (0.40, -3.15, 1.30), 50, 0, {'open': 0.7, 'lock_turn': 1, 'fill': 1}),
    'lock_edge':         ((1.40, -2.78, 0.42), (1.09, -2.97, 0.38), 32, 0, {'open': 0.32, 'fill': 1}),
    'thumbturn':         ((0.98, -3.05, 0.55), (1.16, -3.50, 0.42), 30, 0, {'fill': 1}),
    'light_line':        ((0.72, -4.70, -0.60), (0.72, -3.62, -0.72), 40, 0, {}),
    # part 03: the character (Char_Root at (0.72, -6.3), facing the door; 'char_rot' turns him about z)
    'char_back':         ((0.72, -8.70, 0.30), (0.72, -6.30, 0.12), 46, 0, {}),
    'char_front3q':      ((1.20, -4.25, 0.35), (0.72, -6.30, 0.10), 46, 0, {'fill': 0.15}),
    'char_side':         ((0.72, -8.70, 0.30), (0.72, -6.30, 0.12), 46, 0, {'char_rot': math.pi / 2, 'fill': 0.12}),
    'logo_close':        ((0.72, -7.05, 0.62), (0.72, -6.30, 0.56), 30, 0, {'fill': 0.08}),
    'hood_side':         ((0.72, -7.15, 0.95), (0.72, -6.30, 0.90), 30, 0, {'char_rot': math.pi / 2, 'fill': 0.12}),
    'hood_front3q':      ((1.15, -5.60, 0.98), (0.72, -6.30, 0.90), 32, 0, {'fill': 0.15}),
    'hood_back3q':       ((1.20, -7.20, 1.05), (0.72, -6.30, 0.88), 32, 0, {'fill': 0.1}),
    'cuff_hand':         ((1.38, -5.75, 0.45), (1.10, -6.30, 0.30), 32, 0, {'fill': 0.12}),
    'pocket':            ((0.80, -5.20, 0.42), (0.72, -6.30, 0.33), 36, 0, {'fill': 0.15}),
    'trainers':          ((1.15, -5.30, -0.45), (0.72, -6.30, -0.66), 34, 0, {'fill': 0.15}),
}


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if not args:
        raise SystemExit('usage: ... --python intro-preview.py -- <outdir> [view ...]')
    out, only = args[0], args[1:]
    unknown = [v for v in only if v not in VIEWS]
    if unknown:
        raise SystemExit(f'unknown views {unknown}; known: {", ".join(VIEWS)}')
    sc = bpy.context.scene
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'  # headless runs don't keep the preference
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = 24
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = 'OPTIX'
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 960, 540, 100
    sc.render.use_motion_blur = False
    sc.render.image_settings.file_format = 'JPEG'
    sc.render.image_settings.color_depth = '8'
    sc.render.image_settings.color_mode = 'RGB'

    ctrl = bpy.data.objects.get('Door_Ctrl')  # None before part 02 is built
    char = bpy.data.objects.get('Char_Root')  # None before part 03 is built
    lights = bpy.data.objects.get('Intro_Lights_Ctrl')
    base = {k: lights[k] for k in lights.keys()} if lights else {}
    fill = bpy.data.objects.new('PreviewFill', bpy.data.lights.new('PreviewFill', 'AREA'))
    fill.data.size = 1.5
    fill.data.color = (1.0, 0.86, 0.72)
    sc.collection.objects.link(fill)
    cam = bpy.data.objects.new('PreviewCam', bpy.data.cameras.new('PreviewCam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.clip_start = 0.01

    for name, (pos, look, vfov, ev, ov) in VIEWS.items():
        if only and name not in only:
            continue
        if ctrl is not None:
            for k in ('open', 'lock_turn', 'handle'):
                ctrl[k] = float(ov.get(k, 0.0))
            ctrl.update_tag()  # drivers only re-evaluate after this and a frame change
        if char is not None:
            char.rotation_euler.z = math.pi + ov.get('char_rot', 0.0)
        if lights is not None:
            for k, v in base.items():
                lights[k] = float(ov.get(k, v))
            lights.update_tag()
        fill.data.energy = 120.0 * ov.get('fill', 0)
        fill.location = Vector(pos) + Vector((0, 0, 0.9))
        fill.rotation_euler = (Vector(look) - fill.location).to_track_quat('-Z', 'Y').to_euler()
        sc.frame_set(sc.frame_current)
        bpy.context.view_layer.update()
        cam.location = Vector(pos)
        cam.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        cam.data.angle_y = math.radians(vfov)
        sc.view_settings.exposure = ev
        sc.render.filepath = os.path.join(out, name + '.jpg')
        bpy.ops.render.render(write_still=True)
        print('[intro-preview]', name, flush=True)


main()
