"""The yeti: a few rigid parts, each a smooth blend of simple shapes with its own fur.

blender -b -P art/yeti.py -- --pose sleep --size 1024 --out yeti-sleep
"""
import argparse
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapes import ellipsoid, fractal, limb, length, noise, rotation, smooth_max, smooth_min, surface  # noqa: E402


# --- shapes, each in the frame of its own part -------------------------------------------------

def torso_fur(p):
    d = ellipsoid(p, (0, 0.20, 0.70), (0.66, 0.56, 0.70))
    d = smooth_min(d, ellipsoid(p, (0, 0.12, 1.06), (0.56, 0.44, 0.34)), 0.18)
    for s in (-1, 1):
        d = smooth_min(d, ellipsoid(p, (s * 0.40, -0.40, 0.54), (0.25, 0.33, 0.31)), 0.10)
        d = smooth_min(d, limb(p, (s * 0.41, -0.52, 0.48), (s * 0.40, -0.58, 0.20), 0.21, 0.185), 0.08)
    return smooth_max(d, 0.02 - p[:, 2], 0.05)


def feet_skin(p):
    d = np.full(len(p), 9.0, np.float32)
    for s in (-1, 1):
        turn = rotation(x=16, z=s * 11)
        c = np.array((s * 0.41, -0.80, 0.135))
        foot = ellipsoid(p, c, (0.165, 0.25, 0.115), turn)
        q = (p - c.astype(np.float32)) @ turn.astype(np.float32)
        for i, (x, y, r) in enumerate([(-0.115, -0.215, 0.062), (-0.035, -0.255, 0.056), (0.045, -0.250, 0.052), (0.115, -0.215, 0.047)]):
            foot = smooth_min(foot, length((q - np.float32([s * x * -1, y, 0.015])) / np.float32([1, 1.15, 1.05])) - r, 0.022)
        d = np.minimum(d, foot)
    return d


HEAD_FACE = np.float32([0, -0.30, -0.05])


def head_fur(p):
    d = ellipsoid(p, (0, 0.06, 0.04), (0.45, 0.43, 0.43))
    d = smooth_min(d, ellipsoid(p, (0, -0.10, 0.225), (0.34, 0.335, 0.215)), 0.10)
    d = smooth_min(d, ellipsoid(p, (0, -0.06, -0.22), (0.36, 0.34, 0.24)), 0.12)
    return d


def tube(p, points, radii):
    d = np.full(len(p), 9.0, np.float32)
    for a, b, ra, rb in zip(points, points[1:], radii, radii[1:]):
        d = np.minimum(d, limb(p, a, b, ra, rb))
    return d


def lip(p, z, radius, bow):
    """One lip. The corners sit a little higher than the middle, bow lifts the centre again."""
    x = np.linspace(-0.215, 0.215, 27)
    points = np.stack([x, -0.520 + 1.75 * x * x, z + 0.95 * x * x + bow * np.exp(-((x / 0.05) ** 2))], -1)
    return tube(p, points, radius * (1 - 0.72 * (x / 0.215) ** 4))


def face_skin(p, lid):
    d = ellipsoid(p, (0, -0.19, -0.075), (0.345, 0.275, 0.300))
    # soft brow over both eyes, higher in the middle so the face looks at peace
    for s in (-1, 1):
        t = np.linspace(0, 1, 15)
        arc = np.stack([s * (0.020 + 0.275 * t), -0.452 + 0.118 * t**2.4, 0.172 + 0.020 * np.sin(t * 2.6) - 0.100 * t**3], -1)
        d = smooth_min(d, tube(p, arc, 0.012 + 0.026 * np.sin(np.pi * np.clip(t * 0.92 + 0.10, 0, 1)) ** 0.8), 0.050)
    # muzzle and lips
    d = smooth_min(d, ellipsoid(p, (0, -0.370, -0.185), (0.235, 0.145, 0.120)), 0.07)
    d = smooth_min(d, lip(p + np.float32([0, 0.012, 0]), -0.172, 0.034, 0.005), 0.012)
    d = smooth_min(d, lip(p + np.float32([0, 0.010, 0]), -0.243, 0.040, -0.004), 0.012)
    d = smooth_max(d, -lip(p + np.float32([0, 0.046, 0]), -0.205, 0.011, 0.0), 0.007)
    # nose
    d = smooth_min(d, ellipsoid(p, (0, -0.492, -0.062), (0.072, 0.052, 0.044)), 0.040)
    for s in (-1, 1):
        d = smooth_min(d, ellipsoid(p, (s * 0.050, -0.500, -0.072), (0.036, 0.036, 0.029)), 0.022)
        d = smooth_max(d, -ellipsoid(p, (s * 0.040, -0.540, -0.080), (0.015, 0.026, 0.011)), 0.010)
    # eye sockets, the lids fill them again
    for s in (-1, 1):
        d = smooth_max(d, -ellipsoid(p, (s * 0.150, -0.470, 0.062), (0.110, 0.080, 0.066)), 0.034)
        d = smooth_min(d, lids(p, s, lid), 0.014)
    # ears
    for s in (-1, 1):
        turn = rotation(z=s * -26, y=s * 10)
        ear = ellipsoid(p, (s * 0.470, 0.03, 0.00), (0.090, 0.055, 0.112), turn)
        ear = smooth_max(ear, -ellipsoid(p, (s * 0.482, -0.030, 0.00), (0.056, 0.045, 0.074), turn), 0.022)
        d = smooth_min(d, ear, 0.02)
    return d


def lash_line(side):
    """The dark line where a closed lid meets the cheek."""
    x = np.linspace(-0.088, 0.088, 21)
    r = np.sqrt((EYE_R + 0.0125) ** 2 - x * x)
    angle = np.radians(-15 - 15 * (1 - (x / 0.088) ** 2))
    q = np.stack([x * 1.06, -np.cos(angle) * r, np.sin(angle) * r * 0.92], -1)
    return q + EYE * np.float32([side, 1, 1]), 0.0068 * (1 - 0.75 * np.abs(x / 0.088) ** 2.5)


EYE = np.float32([0.148, -0.398, 0.058])
EYE_R = 0.098


def lids(p, side, lid):
    """Two shells over the eyeball. lid 0 is shut, 1 is as open as this sleepy yeti gets."""
    q = (p - EYE * np.float32([side, 1, 1])) / np.float32([1.06, 1.0, 0.92])
    shell = length(q) - (EYE_R + 0.010)
    angle = np.degrees(np.arctan2(q[:, 2], -q[:, 1]))
    sag = 14 * (q[:, 0] / EYE_R) ** 2
    upper = np.float32(-17 + 32 * lid) + sag
    lower = np.float32(-17 - 13 * lid) + sag
    cut = np.maximum(lower + 1.6 - angle, angle - (upper - 1.6)) * np.float32(-math.pi / 180 * EYE_R)
    gap = -cut  # negative inside the slit between the lids
    return smooth_max(shell, -(gap + 0.004), 0.006)


def horns(p):
    d = np.full(len(p), 9.0, np.float32)
    for s in (-1, 1):
        d = np.minimum(d, limb(p, (s * 0.205, -0.06, 0.36), (s * 0.250, -0.10, 0.530), 0.066, 0.040))
        d = smooth_min(d, limb(p, (s * 0.250, -0.10, 0.530), (s * 0.252, -0.135, 0.625), 0.040, 0.010), 0.03)
    return d


def arm_fur(p):
    """Along +x from the shoulder at the origin."""
    d = limb(p, (0, 0, 0), (0.44, 0, 0), 0.200, 0.165)
    return smooth_min(d, ellipsoid(p, (0.02, 0.02, 0.0), (0.22, 0.22, 0.22)), 0.06)


def forearm_fur(p):
    return smooth_min(limb(p, (0, 0, 0), (0.52, 0, 0), 0.165, 0.130), ellipsoid(p, (0.36, 0, 0), (0.19, 0.150, 0.150)), 0.06)


def hand_skin(p, spread):
    """A mitten of a hand at the end of the forearm, palm towards -z."""
    p = p - np.float32([0.06, 0, 0])
    d = ellipsoid(p, (0.60, 0, 0), (0.125, 0.118, 0.066))
    for y, reach in ((-0.084, 0.785), (-0.029, 0.815), (0.030, 0.805), (0.084, 0.765)):
        tip = (reach - 0.03 * (1 - spread), y * (1 + 0.75 * spread), -0.075 * (1 - spread))
        mid = (0.715, y * (1 + 0.3 * spread), 0.002)
        d = smooth_min(d, limb(p, (0.62, y * 0.9, 0), mid, 0.043, 0.041), 0.020)
        d = smooth_min(d, limb(p, mid, tip, 0.041, 0.036), 0.012)
    d = smooth_min(d, limb(p, (0.57, -0.09, -0.01), (0.67, -0.150 - 0.05 * spread, -0.04), 0.046, 0.038), 0.026)
    return d


# --- poses -------------------------------------------------------------------------------------

def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def ease(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def pose_sleep():
    return dict(
        head=(0.02, -0.36, 1.235), roll=-15.0, pitch=17.0, yaw=-8.0, lid=0.0,
        left=((-0.50, 0.02, 1.00), (-0.63, -0.44, 0.70), (0.02, -0.76, 0.835)),
        right=((0.50, 0.02, 1.00), (0.64, -0.50, 0.66), (-0.02, -0.90, 0.735)),
        spread=0.0,
    )


def pose_awake():
    return dict(
        head=(0.0, -0.27, 1.350), roll=4.0, pitch=-3.0, yaw=5.0, lid=1.0,
        left=((-0.50, 0.02, 1.00), (-0.68, -0.42, 0.70), (-0.18, -0.80, 0.76)),
        right=((0.50, 0.02, 1.02), (0.80, -0.24, 0.98), (0.83, -0.47, 1.42)),
        spread=1.0,
    )


def pose_between(t):
    """0 asleep, 1 awake with a raised hand. The eyes open first, then the head comes up, then the arm."""
    a, b = pose_sleep(), pose_awake()
    lid, head, arm = ease(t / 0.35), ease((t - 0.12) / 0.45), ease((t - 0.40) / 0.60)
    out = dict(lid=a["lid"] + (b["lid"] - a["lid"]) * lid, spread=arm)
    out["head"] = mix(a["head"], b["head"], head)
    for k in ("roll", "pitch", "yaw"):
        out[k] = a[k] + (b[k] - a[k]) * head
    out["left"] = tuple(mix(x, y, head) for x, y in zip(a["left"], b["left"]))
    # the hand swings out to the side on its way up, or it would cross the face
    via = ((0.50, 0.02, 1.01), (0.90, -0.46, 0.72), (0.98, -0.92, 0.66))
    out["right"] = tuple(mix(mix(x, v, arm), mix(v, y, arm), arm) for x, v, y in zip(a["right"], via, b["right"]))
    return out


# --- meshes, fur and materials -----------------------------------------------------------------

def mesh_object(name, vertices, quads, material):
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(vertices))
    mesh.vertices.foreach_set("co", vertices.astype(np.float32).ravel())
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set("vertex_index", quads.astype(np.int32).ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.validate()
    mesh.shade_smooth()
    mesh.materials.append(material)
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    return item


def gradient(distance, p, e=0.004):
    g = np.stack([distance(p + d) - distance(p - d) for d in np.eye(3, dtype=np.float32) * e], -1)
    return g / np.maximum(length(g), 1e-6)[:, None]


def fur_object(name, distance, vertices, quads, material, flow, reach, density, keep, seed, lift=0.55, gravity=0.35, points=9):
    """Strands grown from random points of the mesh. `flow` and `reach` map roots to direction and length."""
    rng = np.random.default_rng(seed)
    a, b, c, d = (vertices[quads[:, i]] for i in range(4))
    area = 0.5 * length(np.cross(c - a, d - b))
    count = int(area.sum() * density)
    face = rng.choice(len(quads), count, p=area / area.sum())
    u, v = rng.random((2, count, 1), dtype=np.float32)
    root = (1 - u) * (1 - v) * a[face] + u * (1 - v) * b[face] + u * v * c[face] + (1 - u) * v * d[face]
    root = root[keep(root)]
    normal = gradient(distance, root)

    down = flow(root)
    down = down - (down * normal).sum(-1, keepdims=True) * normal
    down /= np.maximum(length(down), 1e-6)[:, None]
    wild = np.stack([fractal(root * 5.5, 3, seed + 100 + i) for i in range(3)], -1)
    wild += 0.30 * rng.normal(size=root.shape).astype(np.float32)
    long = reach(root) * (0.78 + 0.35 * rng.random(len(root), dtype=np.float32)) * (1 + 0.22 * noise(root * 7, seed + 7))

    t = np.linspace(0, 1, points, dtype=np.float32)
    start = normal * lift + down * (1 - lift) + 0.22 * wild
    start /= length(start)[:, None]
    end = normal * lift * 0.12 + down + 0.42 * wild - np.float32([0, 0, gravity])
    end /= length(end)[:, None]
    strand = np.empty((len(root), points, 3), np.float32)
    strand[:, 0] = root - normal * 0.006
    for i in range(1, points):
        heading = start + (end - start) * t[i] ** 0.8
        heading /= length(heading)[:, None]
        strand[:, i] = strand[:, i - 1] + heading * (long / (points - 1))[:, None]

    # tips gather around the nearest guide strand
    cell = 0.050
    keys = np.floor(root / cell + 0.35 * np.stack([noise(root * 9, seed + 40 + i) for i in range(3)], -1)).astype(np.int64)
    _, owner = np.unique(keys @ np.int64([73856093, 19349663, 83492791]), return_inverse=True)
    guide = np.zeros(owner.max() + 1, np.int64)
    guide[owner] = np.arange(len(root))
    offset = strand[guide[owner]] - strand
    pull = (0.62 * t**1.6)[None, :, None] * (0.6 + 0.4 * rng.random((len(root), 1, 1), dtype=np.float32))
    strand += offset * pull

    curves = bpy.data.hair_curves.new(name)
    curves.add_curves([points] * len(root))
    curves.attributes["position"].data.foreach_set("vector", strand.ravel())
    radius = curves.attributes.new("radius", "FLOAT", "POINT")
    radius.data.foreach_set("value", np.tile(0.00165 * (1 - 0.82 * t**1.4), len(root)).astype(np.float32))
    curves.materials.append(material)
    item = bpy.data.objects.new(name, curves)
    bpy.context.scene.collection.objects.link(item)
    return item


def node(tree, kind, **inputs):
    n = tree.nodes.new(kind)
    for key, value in inputs.items():
        n.inputs[key.replace("_", " ")].default_value = value
    return n


def skin_material(name, base, deep, roughness=0.52):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Subsurface Weight"].default_value = 0.35
    bsdf.inputs["Subsurface Radius"].default_value = (0.35, 0.55, 1.0)
    bsdf.inputs["Subsurface Scale"].default_value = 0.035
    ao = tree.nodes.new("ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.07
    ao.samples = 8
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.25, (*deep, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.92, (*base, 1)
    blotch = node(tree, "ShaderNodeTexNoise", Scale=14.0, Detail=6.0)
    tint = tree.nodes.new("ShaderNodeMix")
    tint.data_type, tint.blend_type = "RGBA", "SOFT_LIGHT"
    tint.inputs["Factor"].default_value = 0.35
    pores = node(tree, "ShaderNodeTexVoronoi", Scale=95.0)
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.10
    bump.inputs["Distance"].default_value = 0.01
    link = tree.links.new
    link(ao.outputs["AO"], ramp.inputs["Fac"])
    colour = [s for s in tint.inputs if s.type == "RGBA"]
    link(ramp.outputs["Color"], colour[0])
    link(blotch.outputs["Fac"], colour[1])
    link([s for s in tint.outputs if s.type == "RGBA"][0], bsdf.inputs["Base Color"])
    link(pores.outputs["Distance"], bump.inputs["Height"])
    link(bump.outputs["Normal"], bsdf.inputs["Normal"])
    link(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return material


def fur_material(name, colour):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    hair = tree.nodes.new("ShaderNodeBsdfHairPrincipled")
    hair.parametrization = "COLOR"
    hair.inputs["Roughness"].default_value = 0.34
    hair.inputs["Radial Roughness"].default_value = 0.42
    hair.inputs["Random Roughness"].default_value = 0.25
    info = tree.nodes.new("ShaderNodeHairInfo")
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*(c * 0.80 for c in colour), 1)
    ramp.color_ramp.elements[1].color = (*colour, 1)
    tree.links.new(info.outputs["Random"], ramp.inputs["Fac"])
    tree.links.new(ramp.outputs["Color"], hair.inputs["Color"])
    tree.links.new(hair.outputs["BSDF"], out.inputs["Surface"])
    return material


def plain_material(name, colour, roughness, coat=0.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*colour, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Coat Weight"].default_value = coat
    return material


def bone(a, b, up=(0, 0, 1)):
    """Matrix that puts +x along a -> b, with the start at a."""
    a, b = Vector(a), Vector(b)
    x = (b - a).normalized()
    y = Vector(up).cross(x).normalized()
    z = x.cross(y)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = a
    return m


class Yeti:
    def __init__(self, density, fur=(0.93, 0.955, 0.985), lash=1.25):
        self.lash_width = lash
        self.fur = fur_material("fur", fur)
        self.skin = skin_material("skin", (0.052, 0.205, 0.430), (0.012, 0.045, 0.130))
        self.horn = plain_material("horn", (0.085, 0.165, 0.275), 0.38, 0.3)
        self.eye = plain_material("eye", (0.86, 0.90, 0.92), 0.12, 1.0)
        self.iris = plain_material("iris", (0.012, 0.020, 0.035), 0.08, 1.0)
        self.lash = plain_material("lash", (0.006, 0.014, 0.030), 0.55)
        self.density = density
        self.parts = {}
        self._torso()
        self._head()
        self._arms()

    def _grow(self, name, distance, box, step, **fur):
        v, q = surface(distance, *box, step)
        base = mesh_object(name, v, q, self.under)
        hair = fur_object(name + "-fur", distance, v, q, self.fur, density=self.density, **fur)
        return [base, hair]

    @property
    def under(self):
        if not hasattr(self, "_under"):
            self._under = plain_material("under", (0.20, 0.30, 0.42), 0.9)
        return self._under

    def _torso(self):
        def flow(p):
            out = np.zeros_like(p)
            out[:, 2] = -1
            out[:, 0] = 0.25 * np.sign(p[:, 0]) * (np.abs(p[:, 0]) > 0.1)
            return out

        items = self._grow(
            "torso", torso_fur, ((-0.85, -0.95, -0.04), (0.85, 0.85, 1.5)), 0.022,
            flow=flow, reach=lambda p: 0.185 - 0.045 * (p[:, 2] < 0.32) - 0.03 * (p[:, 1] < -0.45),
            keep=lambda p: (feet_skin(p) > 0.012) & (p[:, 2] > 0.05) & (p[:, 1] < 0.62), seed=1,
        )
        v, q = surface(feet_skin, (-0.72, -1.2, -0.02), (0.72, -0.45, 0.42), 0.011)
        items.append(mesh_object("feet", v, q, self.skin))
        self.parts["torso"] = items

    def _head(self):
        def flow(p):
            away = p - HEAD_FACE
            away[:, 1] = np.maximum(away[:, 1], 0) * 0.9
            away /= np.maximum(length(away), 1e-6)[:, None]
            sweep = away + np.float32([0, 0.25, -0.30])
            front = np.clip((p[:, 2] - 0.08) / 0.10, 0, 1) * np.clip((0.10 - p[:, 1]) / 0.15, 0, 1)
            sweep[:, 2] += 1.25 * front
            return sweep

        def reach(p):
            crown = np.clip((p[:, 2] - 0.18) / 0.25, 0, 1) * np.exp(-((p[:, 0] / 0.22) ** 2))
            beard = np.clip((-0.12 - p[:, 2]) / 0.2, 0, 1)
            hairline = np.clip((face_skin(p, 0.0) - 0.004) / 0.05, 0, 1)
            return (0.135 + 0.075 * crown + 0.075 * beard) * (0.45 + 0.55 * hairline)

        shut = lambda p: face_skin(p, 0.0)
        items = self._grow(
            "head", head_fur, ((-0.62, -0.55, -0.60), (0.62, 0.62, 0.60)), 0.018,
            flow=flow, reach=reach, seed=2, lift=0.60, gravity=0.10,
            keep=lambda p: (shut(p) > 0.004) & (horns(p) > 0.004),
        )
        v, q = surface(horns, (-0.42, -0.30, 0.25), (0.42, 0.10, 0.70), 0.009)
        items.append(mesh_object("horns", v, q, self.horn))
        self.parts["head"] = items
        self.lashes = [self._lash(s) for s in (-1, 1)]
        self.face = None

    def _lash(self, side):
        points, radii = lash_line(side)
        curve = bpy.data.curves.new("lash", "CURVE")
        curve.dimensions, curve.bevel_depth, curve.bevel_resolution, curve.use_fill_caps = "3D", 1.0, 3, True
        line = curve.splines.new("POLY")
        line.points.add(len(points) - 1)
        for point, at, radius in zip(line.points, points, radii):
            point.co, point.radius = (*map(float, at), 1), float(radius) * self.lash_width
        curve.materials.append(self.lash)
        item = bpy.data.objects.new("lash", curve)
        bpy.context.scene.collection.objects.link(item)
        return item

    def _arms(self):
        along = lambda p: np.tile(np.float32([1.0, 0, 0]), (len(p), 1))
        for side in ("left", "right"):
            seed = 3 if side == "left" else 5
            self.parts[side + "-arm"] = self._grow(
                side + "-arm", arm_fur, ((-0.30, -0.30, -0.30), (0.68, 0.30, 0.30)), 0.022,
                flow=along, reach=lambda p: np.full(len(p), 0.165, np.float32), keep=lambda p: p[:, 0] > -0.12, seed=seed,
            )
            self.parts[side + "-fore"] = self._grow(
                side + "-fore", forearm_fur, ((-0.24, -0.26, -0.26), (0.70, 0.26, 0.26)), 0.020,
                flow=along, reach=lambda p: 0.150 - 0.05 * np.clip((p[:, 0] - 0.35) / 0.2, 0, 1), keep=lambda p: p[:, 0] < 0.52, seed=seed + 1,
            )
        self.hands = {}

    def _replace(self, old, name, distance, box, step, material):
        if old:
            mesh = old.data
            bpy.data.objects.remove(old)
            bpy.data.meshes.remove(mesh)
        v, q = surface(distance, *box, step)
        return mesh_object(name, v, q, material)

    def set(self, pose, fine=0.0075):
        turn = rotation(x=pose["pitch"], y=pose["roll"], z=pose["yaw"])
        at = Matrix(turn.tolist()).to_4x4()
        at.translation = Vector(pose["head"])
        self.face = self._replace(
            self.face, "face", lambda p: face_skin(p, pose["lid"]), ((-0.62, -0.62, -0.42), (0.62, 0.16, 0.36)), fine, self.skin
        )
        for item in self.parts["head"] + self.lashes + [self.face]:
            item.matrix_world = at
        for item in self.lashes:
            item.hide_render = pose["lid"] > 0.02
        self._eyes(at, pose["lid"])

        for side in ("left", "right"):
            shoulder, elbow, wrist = pose[side]
            self._place(self.parts[side + "-arm"], bone(shoulder, elbow))
            fore = bone(elbow, wrist, up=(0, 0, 1) if pose["spread"] < 0.5 or side == "left" else (0.2, 1, 0))
            self._place(self.parts[side + "-fore"], fore)
            spread = pose["spread"] if side == "right" else 0.0
            self.hands[side] = self._replace(
                self.hands.get(side), side + "-hand", lambda p: hand_skin(p, spread), ((0.44, -0.26, -0.14), (0.98, 0.20, 0.12)), 0.0095, self.skin
            )
            self.hands[side].matrix_world = fore

    @staticmethod
    def _place(items, matrix):
        for item in items:
            item.matrix_world = matrix

    def _eyes(self, at, lid):
        for name in [o.name for o in bpy.data.objects if o.name.startswith("eye")]:
            bpy.data.objects.remove(bpy.data.objects[name])
        for s in (-1, 1):
            centre = Vector((float(EYE[0]) * s, float(EYE[1]), float(EYE[2])))
            bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=EYE_R)
            ball = bpy.context.object
            ball.name = f"eye-ball-{s}"
            ball.data.materials.append(self.eye if lid > 0.02 else self.lash)
            bpy.ops.object.shade_smooth()
            ball.matrix_world = at @ Matrix.Translation(centre) @ Matrix.Diagonal((1.06, 1.0, 0.92, 1))
            if lid <= 0.02:
                continue
            bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=0.050)
            iris = bpy.context.object
            iris.name = f"eye-iris-{s}"
            iris.data.materials.append(self.iris)
            bpy.ops.object.shade_smooth()
            look = centre + Vector((-0.012 * s, -EYE_R * 0.955, -0.006))
            iris.matrix_world = at @ Matrix.Translation(look) @ Matrix.Diagonal((1.0, 0.14, 1.0, 1))


# Width of the picture in units at the distance of the yeti. The page needs the same number.
FRAME = 2.5


# --- light, camera, render ---------------------------------------------------------------------

def studio(size, samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "OPTIX"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 16
    scene.cycles.transmission_bounces = 12
    scene.cycles.diffuse_bounces = 5
    scene.cycles_curves.shape = "RIBBONS"
    scene.render.film_transparent = True
    scene.render.use_persistent_data = True
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = next(
        (i for i in ("AgX - Medium High Contrast", "Medium High Contrast") if i in _looks(scene)), "None"
    )

    world = bpy.data.worlds.new("dusk")
    world.use_nodes = True
    scene.world = world
    tree = world.node_tree
    background = next(n for n in tree.nodes if n.type == "BACKGROUND")
    coordinate = tree.nodes.new("ShaderNodeTexCoord")
    split = tree.nodes.new("ShaderNodeSeparateXYZ")
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.20, (0.10, 0.20, 0.33, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.95, (0.36, 0.60, 0.86, 1)
    add = tree.nodes.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"
    add.inputs[1].default_value = add.inputs[2].default_value = 0.5
    tree.links.new(coordinate.outputs["Generated"], split.inputs[0])
    tree.links.new(split.outputs["Z"], add.inputs[0])
    tree.links.new(add.outputs[0], ramp.inputs["Fac"])
    tree.links.new(ramp.outputs["Color"], background.inputs["Color"])
    background.inputs["Strength"].default_value = 0.42

    lamp("sun", (4.2, -3.4, 1.9), (0, -0.2, 0.9), 560, 0.8, (1.0, 0.56, 0.30))
    lamp("sky", (-3.0, -2.2, 4.4), (0, 0, 1.0), 150, 3.0, (0.56, 0.80, 1.0))
    lamp("rim", (-2.4, 3.6, 2.6), (0, 0, 1.0), 300, 1.2, (0.45, 0.78, 1.0))

    camera = bpy.data.cameras.new("camera")
    camera.lens = 110
    item = bpy.data.objects.new("camera", camera)
    scene.collection.objects.link(item)
    item.location = (0, -8.0, 1.35)
    aim = Vector((0.0, 0, 0.98)) - item.location
    item.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
    camera.sensor_width = 36
    camera.lens = 36 / (FRAME / 8.0)
    scene.camera = item
    return scene


def _looks(scene):
    return [i.identifier for i in scene.view_settings.bl_rna.properties["look"].enum_items_static]


def lamp(name, at, to, power, size, colour):
    light = bpy.data.lights.new(name, "AREA")
    light.energy, light.size, light.color = power, size, colour
    item = bpy.data.objects.new(name, light)
    bpy.context.scene.collection.objects.link(item)
    item.location = at
    item.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--pose", default="sleep")
    args.add_argument("--size", type=int, default=512)
    args.add_argument("--samples", type=int, default=64)
    args.add_argument("--density", type=float, default=26000)
    args.add_argument("--fine", type=float, default=0.0075)
    args.add_argument("--out", default="yeti")
    args = args.parse_args(sys.argv[sys.argv.index("--") + 1 :])

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module="cycles")
    scene = studio(args.size, args.samples)
    start = time.time()
    yeti = Yeti(args.density)
    print(f"built in {time.time() - start:.1f} s")
    poses = {"sleep": pose_sleep(), "awake": pose_awake()}
    yeti.set(poses.get(args.pose) or pose_between(float(args.pose)), args.fine)
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = os.path.abspath(args.out)
    start = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"rendered in {time.time() - start:.1f} s")


if __name__ == "__main__":
    main()
