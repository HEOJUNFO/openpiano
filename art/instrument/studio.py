"""Run this script with the Blender command in build.sh."""
import bpy
import json
import math
import os
import sys
import time
from mathutils import Matrix, Vector
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
OUT = ROOT / ".work" / "piano"
OUT.mkdir(exist_ok=True, parents=True)
sys.path.insert(0, str(BASE))

from finishes import materials
from action import make_action
from keyboard import make_keyboard
from case import make_case

shots = json.loads((ROOT / "packages" / "motion" / "src" / "data" / "views.json").read_text())
rigs = json.loads((ROOT / "packages" / "stage" / "src" / "data" / "lights.json").read_text())
scene = bpy.context.scene


def world(p):
    return Vector((p[0],-p[2],p[1])) * .001


def camera(name, spec):
    eye, target, vertical, roll = spec
    data = bpy.data.cameras.new(name)
    ob = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(ob)
    ob.location = world(eye)
    ray = world(target) - ob.location
    ob.rotation_euler = (ray.to_track_quat('-Z','Y').to_matrix() @
                         Matrix.Rotation(math.radians(roll),3,'Z')).to_euler()
    data.lens = 36.*9/16/2/math.tan(math.radians(vertical)/2)
    data.sensor_width = 36.
    data.clip_start = .003
    data.clip_end = 80.
    scene.camera = ob


def softbox(name, loc, aim, power, color, w, h, angle=0):
    l = bpy.data.lights.new(name, 'AREA')
    l.energy = power
    l.color = color
    l.shape = 'RECTANGLE'
    l.size = w
    l.size_y = h
    ob = bpy.data.objects.new(name,l)
    bpy.context.collection.objects.link(ob)
    ob.location = Vector(loc)
    rot = (Vector(aim) - ob.location).to_track_quat('-Z','Y').to_matrix()
    ob.rotation_euler = (rot @ Matrix.Rotation(math.radians(angle),3,'Z')).to_euler()
    return ob


def mirror(point, normal, eye, distance):
    """Find where a light must be for the camera to see it in a flat surface."""
    p, n = Vector(point), Vector(normal).normalized()
    v = (Vector(eye) - p).normalized()
    return p + (2 * n.dot(v) * n - v) * distance


def light(name, keys):
    for ob in list(bpy.data.objects):
        if ob.type=='LIGHT':
            bpy.data.objects.remove(ob, do_unlink=True)
    rig = rigs[name]
    key = world(rig["key"])
    eye = world(shots[name][0])
    # The key is opposite the camera. Mirror the other lights with it.
    side = 1 if key.x > 0 else -1
    gain = rig.get("gain", 1)

    def at(x, y, z):
        return (-side*x, y, z)

    def strip(title, pos, aim, power, color, w, h, angle=0):
        ob = softbox(title, pos, aim, power*gain, color, w, h, angle)
        ob.visible_diffuse = False
        return ob

    tungsten = (1, .84, .72)
    amber = (1, .73, .53)
    dusk = (.61, .78, 1)
    # Skim the keyboard from the far side. The shape and position of this
    # lamp also determine the penumbra of the performer's shadow in WebGL.
    lamp = softbox("Key", key, world(rig["aim"]), 8.2*gain, tungsten,
                   rig["width"]*.001, rig["height"]*.001)
    lamp.data.spread = math.radians(111)
    softbox("Edge", at(-.74,.19,.67), (.02,.27,.19), 1.75*gain, amber, .136, .085, 40)
    softbox("Bounce", at(.49,-.71,.34), (0,.31,.02), .92*gain, dusk, 1.04, .79)
    softbox("Card", at(-.36,-.72,.32), (0,.08,.023), .52*gain, dusk, .87, .68, -5)
    # A varnished surface picks up the shape of the room. Place the small
    # reflection cards in the mirror directions of the cabinet mouldings.
    rail = (.08*-side,.298,.23)
    strip("Rail", mirror(rail, (0,-.97,.26), eye, .89), rail, .7, tungsten, .85, .55)
    strip("Cheek", (1.55*side,.3,.5), (.69*side,.12,.2), 2.2, tungsten, .35, .31)
    slip = (.1*-side,-.006,-.026)
    strip("Slip", mirror(slip, (0,-.6,.8), eye, 1.1), slip, 2.6, tungsten, .68, .06)
    strip("Case", at(.5,-.62,.52), (.69*side,.26,.2), .84, dusk, .42, .24)
    softbox("Apron", at(-.55,-.6,.1), (0,0,-.04), .44*gain, tungsten, .5, .25)
    ivory = softbox("Ivory", at(-.37,-.16,.8), (0,.06,0), 2.36*gain, (1,.91,.85), .63, .45)
    ivory.light_linking.receiver_collection = keys
    strip("Specular", at(-.39,-.08,.90), (0,.31,.133), 1.65, tungsten, .063, .058)
    strip("Pearl", at(.32,-.52,.59), (0,.16,.121), 1.18, dusk, .042, .16, 4)
    strip("Rim", at(-.529,-.26,.54), (-.22*side,.30,.314), .7, tungsten, .149, .029, 89)
    strip("Strip", at(-.55,-.46,.14), (0,.32,.10), .93, tungsten, .025, .43, 91)
    if name != 'intimate':
        tops = (-.13*side,.092,.012)
        window = strip("Window", mirror(tops, (0,0,1), eye, .73), tops, .52, dusk, .309, .074, 4)
        window.light_linking.receiver_collection = keys
        strip("Side light", at(-.63,.205,.113), (0,.073,0), .42, amber, .102, .027, 8)
    # Set the low light below the keys so it reaches the fronts of the sharps.
    if name in ('touch', 'level'):
        strip("Kicker", at(.64,-.69,-.11), (0,.04,.011), 1.2, (1,.86,.74), .405, .44, 9)


def configure(width, samples):
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        if os.environ.get("PIANO_CPU"):
            raise TypeError
        prefs.compute_device_type = 'METAL'
        prefs.refresh_devices()
        for dev in prefs.devices:
            dev.use = dev.type == 'METAL'
        if any(dev.use for dev in prefs.devices):
            scene.cycles.device='GPU'
    except TypeError:
        pass
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 7
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 4
    scene.cycles.sample_clamp_indirect = 3.
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = .013
    scene.render.resolution_percentage=100
    scene.render.resolution_x=width
    scene.render.resolution_y=int(width*9/16)
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGB'
    scene.render.image_settings.compression=15
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.view_settings.exposure=float(os.environ.get('PIANO_EV', -1.1))
    scene.world=bpy.data.worlds.new('Black studio')
    scene.world.color=(.016,.021,.031)


def populate():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global scene
    scene = bpy.context.scene
    lib = materials()
    objects = {}
    for part in [make_case(), *make_keyboard(), *make_action()]:
        obj = part.build(lib)
        objects[part.name] = obj
        if part.name in ("Keys","Hammers","Wippens","Levers"):
            for name, values in (("key", [t[0] for t in part.parts]), ("motion", [t[1] for t in part.parts])):
                attr = obj.data.attributes.new(name,"INT","POINT")
                attr.data.foreach_set("value",values)
        print("Prepared",part.name,len(part.points),flush=True)
    return objects


def main(args):
    width, samples, views = int(args[0]), int(args[1]), args[2].split(',')
    level = args[3] if len(args)>3 else 'preview'
    parts = populate()
    configure(width,samples)
    ivory = bpy.data.collections.new("Ivory")
    ivory.objects.link(parts["Keys"])
    if level == "model":
        target = ROOT / 'exports'
        target.mkdir(exist_ok=True)
        for name, spec in shots.items():
            camera(name, spec)
        scene.camera = bpy.data.objects['treble']
        light('treble', ivory)
        scene.render.filepath = "//Upright.png"
        scene.render.fps = 24
        scene.unit_settings.system = "METRIC"
        scene.unit_settings.length_unit = "MILLIMETERS"
        for screen in bpy.data.screens:
            for area in screen.areas:
                if area.type == 'VIEW_3D':
                    space = area.spaces.active
                    space.region_3d.view_perspective = 'CAMERA'
                    space.overlay.show_overlays = False
                    space.shading.color_type = 'MATERIAL'
        bpy.ops.wm.save_as_mainfile(filepath=str(target / 'Upright.blend'), compress=True)
        return
    if level in ("bake","mesh"):
        from pack import write_geometry
        write_geometry(parts)
        if level == "mesh":
            return
    for name in views:
        camera(name, shots[name])
        light(name, ivory)
        for obj in parts.values():
            obj.visible_camera=True
        scene.cycles.samples=samples
        scene.render.filepath=str(OUT / (name+'.png'))
        if level == 'save':
            bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "Studio.blend"),compress=True)
        bpy.ops.render.render(write_still=True)
        if level == "bake":
            for group in ("Keys", "Levers", "Wippens", "Hammers"):
                parts[group].visible_camera=False
            scene.cycles.samples=max(6,samples//3)
            scene.render.filepath=str(OUT / (name+"-open.png"))
            bpy.ops.render.render(write_still=True)
        print("Finished",name,flush=True)


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--')+1:])
