"""Renders the pictures of the yeti that the page uses.

blender -b -P art/sprites.py -- hero            asleep, colour and depth
blender -b -P art/sprites.py -- crowd 2         asleep, second way
blender -b -P art/sprites.py -- wake 0 6        frames 0 to 5 of waking up
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yeti import Yeti, pose_awake, pose_between, pose_sleep, studio  # noqa: E402

FRAMES = 24


def sleeper(kind):
    """The same nap in four slightly different ways, so that a wall of them does not look stamped."""
    pose = pose_sleep()
    change = [
        {},
        dict(roll=11.0, yaw=9.0, pitch=20.0, head=(-0.03, -0.36, 1.225)),
        dict(roll=-6.0, yaw=-3.0, pitch=27.0, head=(0.0, -0.38, 1.200)),
        dict(roll=19.0, yaw=12.0, pitch=13.0, head=(-0.05, -0.33, 1.235)),
    ][kind]
    pose.update(change)
    return pose


def save(scene, name, mode="RGBA"):
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = mode
    scene.render.filepath = os.path.join(os.environ.get("SPRITES", os.getcwd()), name)
    bpy.ops.render.render(write_still=True)


def depth_material(near, far):
    material = bpy.data.materials.new("depth")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    glow = tree.nodes.new("ShaderNodeEmission")
    camera = tree.nodes.new("ShaderNodeCameraData")
    ramp = tree.nodes.new("ShaderNodeMapRange")
    for name, value in (("From Min", near), ("From Max", far), ("To Min", 1.0), ("To Max", 0.0)):
        ramp.inputs[name].default_value = value
    tree.links.new(camera.outputs["View Z Depth"], ramp.inputs["Value"])
    tree.links.new(ramp.outputs["Result"], glow.inputs["Color"])
    tree.links.new(glow.outputs["Emission"], out.inputs["Surface"])
    return material


def main():
    what, *rest = sys.argv[sys.argv.index("--") + 1 :]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module="cycles")

    if what == "hero":
        scene = studio(1024, 128)
        Yeti(30000).set(pose_sleep(), 0.0062)
        save(scene, "sleep.png")
        scene.view_settings.view_transform = "Raw"
        scene.view_settings.look = "None"
        scene.view_layers[0].material_override = depth_material(6.8, 8.4)
        scene.cycles.samples = 12
        save(scene, "sleep-depth.png", "RGB")
    elif what == "crowd":
        kind = int(rest[0])
        scene = studio(512, 128)
        Yeti(22000, lash=2.1).set(sleeper(kind), 0.0085)
        save(scene, f"crowd-{kind}.png")
    elif what == "wake":
        scene = studio(768, 80)
        yeti = Yeti(26000)
        for frame in range(int(rest[0]), int(rest[1])):
            t = frame / (FRAMES - 1)
            yeti.set(pose_awake() if t >= 1 else pose_between(t), 0.0075)
            save(scene, f"wake-{frame:02d}.png")


main()
