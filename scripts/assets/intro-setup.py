"""Create (or refresh) assets-src/blender/intro/intro.blend: render settings and collection skeleton for the
cinematic intro, with the workbench linked (never copied or modified) from workbench.blend.

Run headless:
  blender.exe -b --factory-startup --python scripts/assets/intro-setup.py -- [--force]

--force rebuilds the file from scratch even if it exists (otherwise an existing file is only re-configured:
render settings and links are refreshed, nothing that was built inside it is touched).
"""
import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
WORKBENCH = os.path.join(ROOT, 'assets-src', 'blender', 'workbench', 'workbench.blend')
OUT = os.path.join(ROOT, 'assets-src', 'blender', 'intro', 'intro.blend')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

# Workbench collections the intro shows (Lights_Light is the unbaked light theme; Library/HP_Import are scratch).
LINKED = ['Desk', 'Monitor', 'Laptop', 'Keyboard', 'Headphones', 'Mouse', 'Controller', 'Tablet',
          'Polaroid', 'Chargers', 'Room', 'Lights_Dark']

# Collections the intro parts fill in (intro-plan.html, "Order of work").
SKELETON = {
    'INTRO': ['Room_Extension', 'Door', 'Passage', 'Photos', 'Props', 'Chair', 'Character', 'Lights_Intro',
              'Haze', 'Cameras', 'Logo_Opening'],
}

# Live hero camera, POSES.desk.wide in src: three.js (x, y, z) -> Blender (x, -z, y); fov is vertical.
HERO_POS = Vector((1.287, -2.925, 1.714))
HERO_LOOK = Vector((0.3, -0.1, 0.1))
HERO_VFOV = 28.0


def log(*a):
    print('[intro-setup]', *a, flush=True)


def ensure_collection(name, parent):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
    if c.name not in parent.children:
        parent.children.link(c)
    return c


def gpu_setup():
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        devs = [d for d in prefs.devices if d.type == kind]
        if devs:
            for d in prefs.devices:
                d.use = d.type == kind
            return kind, [d.name for d in devs]
    return None, []


def configure(scene):
    r, c = scene.render, scene.cycles
    try:
        r.engine = 'CYCLES'
    except TypeError as e:
        raise SystemExit(f'Cycles unavailable: {e}')
    kind, _ = gpu_setup()
    c.device = 'GPU' if kind else 'CPU'

    # Tuned Cycles (intro-plan.html, "Camera and look" + render-time risk): measured for real at part 5.
    c.samples = 64
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.02
    c.adaptive_min_samples = 16
    c.use_denoising = True
    c.denoiser = 'OPTIX' if kind == 'OPTIX' else 'OPENIMAGEDENOISE'
    c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    c.use_light_tree = True
    c.max_bounces = 8
    c.diffuse_bounces = 2
    c.glossy_bounces = 2
    c.transmission_bounces = 4
    c.volume_bounces = 1
    c.transparent_max_bounces = 8
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 1.0
    c.sample_clamp_indirect = 10.0
    r.use_persistent_data = True

    # 24 fps, 1080p, 180-degree shutter. The 2.39:1 letterbox is applied in the compositor/page, so frames stay
    # full 16:9 (the bars open at the reveal).
    r.fps, r.fps_base = 24, 1.0
    r.resolution_x, r.resolution_y, r.resolution_percentage = 1920, 1080, 100
    r.use_motion_blur = True
    r.motion_blur_shutter = 0.5
    scene.frame_start, scene.frame_end = 1, 708

    # Output: 16-bit PNG sequence (lossless, re-renderable per frame), encoded with ffmpeg afterwards.
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_depth = '16'
    r.image_settings.color_mode = 'RGB'
    r.filepath = '//../../renders/intro/frame_'
    r.use_file_extension = True
    r.use_overwrite = False
    r.use_placeholder = True

    vs = scene.view_settings
    vs.view_transform = 'AgX'
    try:
        vs.look = 'None'
    except TypeError:
        pass
    vs.exposure, vs.gamma = 0.0, 1.0
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    world = bpy.data.worlds.get('Intro_World') or bpy.data.worlds.new('Intro_World')
    if world.node_tree is None:  # world nodes are always on from Blender 5; use_nodes goes away in 6.0
        world.use_nodes = True
    bg =next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.0, 0.0, 0.0, 1.0)
    bg.inputs['Strength'].default_value = 0.0
    scene.world = world
    return kind


def link_workbench(scene):
    host = ensure_collection('WORKBENCH_LINKED', scene.collection)
    # Point any existing link at the real file (absolute here; save_as_mainfile(relative_remap) makes it
    # relative to intro.blend), and reload it so a link that went stale is repaired.
    for lib in bpy.data.libraries:
        if os.path.basename(bpy.path.abspath(lib.filepath)).lower() == 'workbench.blend':
            lib.filepath = WORKBENCH
            lib.reload()
    have = {c.name for c in host.children}
    missing = [n for n in LINKED if n not in have]
    if missing:
        with bpy.data.libraries.load(WORKBENCH, link=True, relative=False) as (src, dst):
            dst.collections = [n for n in missing if n in src.collections]
        for col in dst.collections:
            if col is not None:
                host.children.link(col)
    return [c.name for c in host.children]


def hero_camera(cams):
    cam = bpy.data.objects.get('Cam_Hero_Live')
    if cam is None:
        cam = bpy.data.objects.new('Cam_Hero_Live', bpy.data.cameras.new('Cam_Hero_Live'))
        cams.objects.link(cam)
    cam.location = HERO_POS
    cam.rotation_mode = 'XYZ'
    cam.rotation_euler = (HERO_LOOK - HERO_POS).to_track_quat('-Z', 'Y').to_euler()
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle_y = math.radians(HERO_VFOV)
    cam.data.clip_start, cam.data.clip_end = 0.01, 100.0
    return cam


def main():
    if os.path.exists(OUT) and '--force' not in ARGS:
        bpy.ops.wm.open_mainfile(filepath=OUT)
        log('opened existing', OUT)
    else:
        bpy.ops.wm.read_homefile(use_empty=True)
        log('new file')
    scene = bpy.context.scene
    scene.name = 'Intro'
    kind = configure(scene)
    linked = link_workbench(scene)
    roots = {k: ensure_collection(k, scene.collection) for k in SKELETON}
    for root, kids in SKELETON.items():
        for k in kids:
            ensure_collection(k, roots[root])
    cam = hero_camera(bpy.data.collections['Cameras'])
    if scene.camera is None:
        scene.camera = cam
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True, relative_remap=True)
    for lib in bpy.data.libraries:  # now that the file has its final location, store links relative to it
        lib.filepath = bpy.path.relpath(bpy.path.abspath(lib.filepath))
    bpy.ops.wm.save_mainfile(compress=True)
    log('device', kind, '| linked', linked)
    log('saved', OUT)


main()
