"""Builds the valley in Blender, bakes its light and writes the files the page loads.

blender -b -P art/valley.py -- preview [hero|well|glacier]
blender -b -P art/valley.py -- sky [again]          mountains all around, and a small sky for fog and mirrors
blender -b -P art/valley.py -- bake floor|glacier|well
blender -b -P art/valley.py -- layout               slots, stream, tree
"""
import gzip
import json
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import land  # noqa: E402
from shapes import ellipsoid, fractal, length, limb, noise, rotation, smooth_max, smooth_min, surface  # noqa: E402

OUT = os.environ.get("VALLEY", os.getcwd())
RANGE = 4.0


# The lamp hangs from the beam, on the side the visitor comes from.
def _lantern():
    incoming = land.PATH[-1] - land.PATH[-14]
    gap = np.arctan2(-incoming[1], -incoming[0])
    side = np.float32([np.cos(gap + np.pi / 2), np.sin(gap + np.pi / 2)])
    return np.float32([land.WELL[0] + side[0] * 0.62, land.WELL[1] + side[1] * 0.62, 1.40])


LANTERN = _lantern()


# --- meshes ------------------------------------------------------------------------------------

def add_mesh(name, points, faces, material=None, colour=None, extra=None):
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set("co", points.astype(np.float32).ravel())
    size = faces.shape[1]
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set("vertex_index", faces.astype(np.int32).ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set("loop_start", np.arange(0, faces.size, size, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.shade_smooth()
    if colour is not None:
        layer = mesh.attributes.new("tone", "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", np.concatenate([colour, np.ones((len(colour), 1), np.float32)], -1).ravel())
    for key, values in (extra or {}).items():
        layer = mesh.attributes.new(key, "FLOAT", "POINT")
        layer.data.foreach_set("value", values.astype(np.float32))
    if material:
        mesh.materials.append(material)
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    return item


def grid_faces(columns, rows):
    i = np.arange(columns * rows).reshape(rows, columns)
    return np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)


def grid_uv(item, columns, rows):
    u = np.tile(np.linspace(0, 1, columns), rows)
    v = np.repeat(np.linspace(0, 1, rows), columns)
    index = np.empty(len(item.data.loops), np.int32)
    item.data.loops.foreach_get("vertex_index", index)
    layer = item.data.uv_layers.new(name="bake")
    layer.data.foreach_set("uv", np.stack([u[index], v[index]], -1).astype(np.float32).ravel())


# --- materials ---------------------------------------------------------------------------------

def ground_material(name, scatter=0.0, bump=0.02):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    tone = tree.nodes.new("ShaderNodeAttribute")
    tone.attribute_name = "tone"
    snow = tree.nodes.new("ShaderNodeAttribute")
    snow.attribute_name = "snow"
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.0
    if scatter:
        bsdf.inputs["Subsurface Weight"].default_value = scatter
        bsdf.inputs["Subsurface Radius"].default_value = (0.25, 0.75, 1.3)
        bsdf.inputs["Subsurface Scale"].default_value = 0.6
    position = tree.nodes.new("ShaderNodeNewGeometry")
    cracks = tree.nodes.new("ShaderNodeTexVoronoi")
    cracks.feature = "DISTANCE_TO_EDGE"
    cracks.inputs["Scale"].default_value = 3.4
    grain = tree.nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 34.0
    grain.inputs["Detail"].default_value = 7.0
    link = tree.links.new
    warp = tree.nodes.new("ShaderNodeVectorMath")
    warp.operation = "MULTIPLY_ADD"
    warp.inputs[1].default_value = (0.16, 0.16, 0.0)
    swirl = tree.nodes.new("ShaderNodeTexNoise")
    swirl.inputs["Scale"].default_value = 2.3
    link(position.outputs["Position"], swirl.inputs["Vector"])
    link(position.outputs["Position"], grain.inputs["Vector"])
    link(swirl.outputs["Color"], warp.inputs[0])
    link(position.outputs["Position"], warp.inputs[2])
    link(warp.outputs[0], cracks.inputs["Vector"])

    edge = tree.nodes.new("ShaderNodeMapRange")
    edge.inputs["From Max"].default_value = 0.035
    link(cracks.outputs["Distance"], edge.inputs["Value"])
    dry = tree.nodes.new("ShaderNodeMix")
    dry.data_type = "FLOAT"
    factors = [s for s in dry.inputs if s.type == "VALUE"]
    link(snow.outputs["Fac"], factors[0])
    link(edge.outputs["Result"], factors[1])
    factors[2].default_value = 1.0
    height = tree.nodes.new("ShaderNodeMath")
    height.operation = "MULTIPLY_ADD"
    height.inputs[1].default_value = 0.55
    link(grain.outputs["Fac"], height.inputs[0])
    link([s for s in dry.outputs if s.type == "VALUE"][0], height.inputs[2])
    relief = tree.nodes.new("ShaderNodeBump")
    relief.inputs["Strength"].default_value = 0.9
    relief.inputs["Distance"].default_value = bump
    link(height.outputs[0], relief.inputs["Height"])
    link(relief.outputs["Normal"], bsdf.inputs["Normal"])

    shade = tree.nodes.new("ShaderNodeMix")
    shade.data_type, shade.blend_type = "RGBA", "MULTIPLY"
    shade.inputs["Factor"].default_value = 0.42
    colours = [s for s in shade.inputs if s.type == "RGBA"]
    link(tone.outputs["Color"], colours[0])
    link([s for s in dry.outputs if s.type == "VALUE"][0], colours[1])
    link([s for s in shade.outputs if s.type == "RGBA"][0], bsdf.inputs["Base Color"])
    return material


def tone_material(name, scatter=0.0, bump=0.0, scale=30.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.0
    tone = tree.nodes.new("ShaderNodeAttribute")
    tone.attribute_name = "tone"
    tree.links.new(tone.outputs["Color"], bsdf.inputs["Base Color"])
    if scatter:
        bsdf.inputs["Subsurface Weight"].default_value = scatter
        bsdf.inputs["Subsurface Radius"].default_value = (0.20, 0.75, 1.35)
        bsdf.inputs["Subsurface Scale"].default_value = 0.9
    if bump:
        grain = tree.nodes.new("ShaderNodeTexNoise")
        grain.inputs["Scale"].default_value = scale
        grain.inputs["Detail"].default_value = 8.0
        relief = tree.nodes.new("ShaderNodeBump")
        relief.inputs["Strength"].default_value = 1.0
        relief.inputs["Distance"].default_value = bump
        tree.links.new(grain.outputs["Fac"], relief.inputs["Height"])
        tree.links.new(relief.outputs["Normal"], bsdf.inputs["Normal"])
    return material


def ice_material():
    """Old ice: blue inside, white where weather and snow reach it."""
    material = tone_material("ice", 0.22, 0.10, 2.6)
    tree = material.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    tone = next(n for n in tree.nodes if n.type == "ATTRIBUTE")
    geometry = tree.nodes.new("ShaderNodeNewGeometry")
    split = tree.nodes.new("ShaderNodeSeparateXYZ")
    ledge = tree.nodes.new("ShaderNodeMapRange")
    ledge.inputs["From Min"].default_value, ledge.inputs["From Max"].default_value = 0.42, 0.72
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    colours = [s for s in mix.inputs if s.type == "RGBA"]
    colours[1].default_value = (0.80, 0.865, 0.93, 1)
    tree.links.new(geometry.outputs["Normal"], split.inputs[0])
    tree.links.new(split.outputs["Z"], ledge.inputs["Value"])
    tree.links.new(ledge.outputs["Result"], next(s for s in mix.inputs if s.type == "VALUE"))
    tree.links.new(tone.outputs["Color"], colours[0])
    tree.links.new(next(s for s in mix.outputs if s.type == "RGBA"), bsdf.inputs["Base Color"])
    return material


# --- things ------------------------------------------------------------------------------------

def floor(columns, rows):
    x, y = land.floor_grid(columns, rows)
    h, colour, snow, bed = land.ground(x, y)
    points = np.stack([x, y, h], -1)
    item = add_mesh("floor", points, grid_faces(columns, rows), ground_material("floor"), colour, dict(snow=snow))
    grid_uv(item, columns, rows)
    # the shaft of the well goes through the floor
    import bmesh

    shape = bmesh.new()
    shape.from_mesh(item.data)
    shape.faces.ensure_lookup_table()
    inside = [f for f in shape.faces if (f.calc_center_median().xy - Vector(land.WELL.tolist())).length < land.WELL_RADIUS]
    bmesh.ops.delete(shape, geom=inside, context="FACES")
    shape.to_mesh(item.data)
    shape.free()
    return item


def glacier(columns, rows):
    points, colour, cover = land.glacier_grid(columns, rows)
    item = add_mesh("glacier", points, grid_faces(columns, rows), ice_material(), colour, dict(snow=cover))
    grid_uv(item, columns, rows)
    return item


def brick(p, centre, half, turn, edge):
    q = np.abs((p - centre) @ turn) - (np.float32(half) - edge)
    return length(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - edge


def well():
    """A ring of field stones with a gap where the stream comes in, two posts, a beam and some pots."""
    rng = np.random.default_rng(8)
    incoming = land.PATH[-1] - land.PATH[-14]
    gap = np.arctan2(-incoming[1], -incoming[0])
    stones, tones = [], []
    for row in range(4):
        height = (0.0, 0.215, 0.425, 0.625)[row]
        count = (14, 13, 14, 12)[row]
        for i in range(count):
            a = (i + 0.5 * (row % 2) + rng.uniform(-0.10, 0.10)) / count * 2 * np.pi
            off = abs((a - gap + np.pi) % (2 * np.pi) - np.pi)
            if off < (0.30 if row == 0 else 0.40):
                continue
            r = land.WELL_RADIUS + 0.13 + rng.uniform(-0.025, 0.025)
            thick = 0.115 if row < 3 else 0.085
            wide = np.pi * r / count * rng.uniform(0.92, 1.02)
            deep = 0.155 if row < 3 else 0.205
            turn = rotation(x=rng.uniform(-4, 4), y=rng.uniform(-4, 4), z=np.degrees(a) + rng.uniform(-5, 5))
            stones.append((np.float32([np.cos(a) * r, np.sin(a) * r, height + 0.09]), (deep, wide, thick), turn.astype(np.float32)))
            tones.append(rng.random())

    def nearest(p):
        best = np.full(len(p), 9.0, np.float32)
        which = np.zeros(len(p), np.int32)
        wobble = 0.024 * fractal(p * 5.2, 3, 81) + 0.008 * noise(p * 26, 82)
        for i, (c, half, turn) in enumerate(stones):
            d = brick(p, c, half, turn, 0.055)
            closer = d < best
            best[closer] = d[closer]
            which[closer] = i
        return best + wobble, which

    v, q = surface(lambda p: nearest(p)[0], (-1.32, -1.32, -0.12), (1.32, 1.32, 0.92), 0.020)
    which = nearest(v)[1]
    tone = np.float32(tones)[which][:, None]
    base = np.float32([0.40, 0.285, 0.205]) * (1 - tone) + np.float32([0.245, 0.205, 0.185]) * tone
    base = base * (0.80 + 0.45 * np.clip(0.5 + 0.5 * fractal(v * 7, 4, 84), 0, 1))[:, None]
    moss = np.clip(fractal(v * 2.1, 3, 86) - 0.35, 0, 1) * np.clip(0.55 - v[:, 2], 0, 1)
    base = base * (1 - moss[:, None]) + np.float32([0.10, 0.125, 0.045]) * moss[:, None]
    parts = [(v, q, base)]

    # the shaft
    a, z = np.meshgrid(np.linspace(0, 2 * np.pi, 121), np.linspace(-3.2, 0.12, 60), indexing="xy")
    a, z = a.ravel(), z.ravel()
    r = land.WELL_RADIUS + 0.035 * np.sin(a * 11 + np.floor((z + 3.2) / 0.24) * 2.1) + 0.04 * noise(np.stack([np.cos(a) * 3, np.sin(a) * 3, z * 4], -1).astype(np.float32), 90)
    wall = np.stack([np.cos(a) * r, np.sin(a) * r, z], -1).astype(np.float32)
    faces = grid_faces(121, 60)[:, ::-1]
    middle_a, middle_z = a[faces].mean(1), z[faces].mean(1)
    open_ = (np.abs((middle_a - gap + np.pi) % (2 * np.pi) - np.pi) < 0.42) & (middle_z > -0.46)
    parts.append((wall, faces[~open_], np.tile(np.float32([0.17, 0.135, 0.115]), (len(wall), 1))))

    # posts, beam, wheel and rope
    side = np.float32([np.cos(gap + np.pi / 2), np.sin(gap + np.pi / 2), 0])
    foot_a, foot_b = side * 1.18, side * -1.18

    def timber(p):
        d = np.full(len(p), 9.0, np.float32)
        for f in (foot_a, foot_b):
            top = f * 0.93 + np.float32([0, 0, 1.82])
            d = smooth_min(d, limb(p, f - np.float32([0, 0, 0.3]), top, 0.072, 0.058), 0.03)
            d = smooth_min(d, limb(p, top, top + f * 0.06 + np.float32([0.12, 0.05, 0.22]), 0.050, 0.034), 0.03)
            d = smooth_min(d, limb(p, top, top - f * 0.06 + np.float32([-0.13, -0.04, 0.21]), 0.050, 0.032), 0.03)
        beam = limb(p, foot_a * 1.12 + np.float32([0, 0, 1.93]), foot_b * 1.12 + np.float32([0, 0, 1.90]), 0.056, 0.048)
        grainy = 0.008 * noise(p * np.float32([19, 19, 4]), 92) + 0.010 * fractal(p * 2.2, 3, 93)
        return np.minimum(d, beam) + grainy

    v, q = surface(timber, (-1.55, -1.55, -0.1), (1.55, 1.55, 2.3), 0.022)
    ring = np.clip(0.5 + 0.7 * noise(v * np.float32([15, 15, 3.5]), 95), 0, 1)[:, None]
    parts.append((v, q, np.float32([0.225, 0.135, 0.080]) * (1 - ring) + np.float32([0.42, 0.290, 0.190]) * ring))

    across = np.float32([-side[1], side[0], 0])

    def wheel(p):
        c = np.float32([0, 0, 1.70])
        q = p - c
        along = q @ side
        radial = np.sqrt(np.maximum((q * q).sum(-1) - along**2, 0))
        rim = np.sqrt((radial - 0.135) ** 2 + (along * 0.9) ** 2) - 0.026
        hub = np.sqrt(radial**2 + np.maximum(np.abs(along) - 0.05, 0) ** 2) - 0.028
        spokes = np.full(len(p), 9.0, np.float32)
        for k in range(3):
            turn = k * np.pi / 3
            tip = (across * np.cos(turn) + np.float32([0, 0, 1]) * np.sin(turn)) * 0.13
            spokes = np.minimum(spokes, limb(p, c - tip, c + tip, 0.012, 0.012))
        strap = limb(p, c + np.float32([0, 0, 0.02]), np.float32([0, 0, 1.90]), 0.012, 0.012)
        return np.minimum(np.minimum(rim, hub), np.minimum(spokes, strap))

    v, q = surface(wheel, (-0.3, -0.3, 1.45), (0.3, 0.3, 1.98), 0.011)
    parts.append((v, q, np.tile(np.float32([0.16, 0.105, 0.075]), (len(v), 1))))

    def rope(p):
        hang = across * 0.135
        d = limb(p, hang + np.float32([0, 0, 1.70]), hang * 0.7 + np.float32([0, 0, 0.62]), 0.013, 0.013)
        pail = hang * 0.7 + np.float32([0, 0, 0.40])
        d = np.minimum(d, limb(p, -hang + np.float32([0, 0, 1.70]), foot_b * 0.94 + np.float32([0, 0, 1.05]), 0.013, 0.013))
        r = np.sqrt((p[:, 0] - pail[0]) ** 2 + (p[:, 1] - pail[1]) ** 2)
        z = p[:, 2] - pail[2]
        outer = np.maximum(r - (0.115 + 0.12 * z), np.abs(z) - 0.12)
        inner = np.maximum(r - (0.100 + 0.12 * z), -(z + 0.095))
        for s in (-1, 1):
            d = np.minimum(d, limb(p, pail + side * s * 0.125 + np.float32([0, 0, 0.11]), pail + np.float32([0, 0, 0.27]), 0.008, 0.008))
        return np.minimum(d, np.maximum(outer, -inner))

    v, q = surface(rope, (-1.3, -1.3, 0.24), (1.3, 1.3, 1.92), 0.013)
    wooden = (v[:, 2] < 0.53) & (np.hypot(v[:, 0], v[:, 1]) < 0.4)
    parts.append((v, q, np.where(wooden[:, None], np.float32([0.21, 0.125, 0.075]), np.float32([0.47, 0.36, 0.235])).astype(np.float32)))

    lantern = LANTERN - np.float32([land.WELL[0], land.WELL[1], 0])

    def metal(p):
        q = p - lantern
        r = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2)
        z = q[:, 2]
        d = np.maximum(r - 0.066, np.abs(z + 0.105) - 0.020)
        d = np.minimum(d, np.maximum(r - (0.070 - 0.55 * np.maximum(z - 0.085, 0)), np.abs(z - 0.105) - 0.028))
        for k in range(4):
            c, e = np.cos(k * np.pi / 2 + 0.4) * 0.056, np.sin(k * np.pi / 2 + 0.4) * 0.056
            d = np.minimum(d, limb(p, lantern + np.float32([c, e, -0.1]), lantern + np.float32([c, e, 0.09]), 0.0055, 0.0055))
        hook = lantern + np.float32([0, 0, 0.13])
        return np.minimum(d, limb(p, hook, np.float32([lantern[0], lantern[1], 1.90]), 0.005, 0.005))

    v, q = surface(metal, lantern - np.float32([0.1, 0.1, 0.16]), lantern + np.float32([0.1, 0.1, 0.52]), 0.0085)
    parts.append((v, q, np.tile(np.float32([0.075, 0.060, 0.050]), (len(v), 1))))

    # clay pots
    for x, y, s, lean, tone in ((1.52, -0.62, 1.0, 0, 0.0), (1.88, -0.12, 0.78, 0, 0.45), (1.28, -1.12, 0.66, 0, 0.8), (2.10, -0.80, 0.60, 74, 0.25)):
        turn = rotation(x=lean, z=25).astype(np.float32)
        c = np.float32([x, y, 0.255 * s if not lean else 0.225 * s])

        def pot(p, c=c, s=s, turn=turn):
            q = (p - c) @ turn / s
            r = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2)
            z = q[:, 2]
            body = np.sqrt((r / 0.27) ** 2 + (z / 0.255) ** 2) * 0.255 - 0.255
            neck = np.maximum(r - (0.115 + 0.6 * np.maximum(z - 0.27, 0)), np.abs(z - 0.27) - 0.065)
            d = smooth_min(body, neck, 0.045)
            inside = np.maximum(r - (0.095 + 0.6 * np.maximum(z - 0.27, 0)), -(z - 0.02))
            inside = np.minimum(inside, np.sqrt((r / 0.245) ** 2 + (z / 0.23) ** 2) * 0.23 - 0.23)
            return np.maximum(d, -inside) * s + 0.0025 * noise(q * 14, 97)

        reach = 0.42 * s
        v, q = surface(pot, c - reach, c + reach + np.float32([0, 0, 0.04]), 0.0125 * max(s, 0.75))
        h = ((v - c) @ turn)[:, 2] / s
        clay = np.float32([0.52, 0.215, 0.105]) * (1 - tone) + np.float32([0.40, 0.175, 0.095]) * tone
        band = (np.abs(h - 0.085) < 0.013) | (np.abs(h - 0.045) < 0.006)
        col = np.where(band[:, None], np.float32([0.62, 0.50, 0.37]), clay) * (0.84 + 0.3 * np.clip(0.5 + 0.5 * fractal(v * 6, 3, 98), 0, 1))[:, None]
        parts.append((v, q, col.astype(np.float32)))

    points, faces, colours, start = [], [], [], 0
    for v, q, c in parts:
        points.append(v + np.float32([land.WELL[0], land.WELL[1], 0.0]))
        faces.append(q + start)
        colours.append(c)
        start += len(v)
    return add_mesh("well", np.concatenate(points), np.concatenate(faces), tone_material("stone", 0, 0.012, 42.0), np.concatenate(colours))


def tree(seed=5, at=(8.6, 1.4), height=4.7):
    """An umbrella thorn. Returns branch segments and leaf positions."""
    rng = np.random.default_rng(seed)
    base = np.float32([at[0], at[1], float(land.ground(np.float32([at[0]]), np.float32([at[1]]), False)[0][0]) - 0.15])
    segments, tips = [], []

    def grow(start, direction, reach, radius, level):
        steps = 4 if level < 3 else 3
        point = start
        for i in range(steps):
            bend = rng.normal(0, 0.16 + 0.05 * level, 3)
            direction = direction + bend
            high = (point[2] - base[2]) / height
            direction[2] = direction[2] * (1 - smooth(high)) + 0.02
            direction = direction / np.linalg.norm(direction)
            following = point + direction * reach / steps
            thin = radius * (1 - 0.32 * (i + 1) / steps)
            segments.append((point, following, radius if i == 0 else last, thin))
            point, last = following, thin
            if level >= 3:
                tips.append(point)
        if level == 5:
            return
        for k in range(3 if level in (0, 1) else rng.integers(2, 4)):
            spread = rng.uniform(0, 2 * np.pi)
            tilt = rng.uniform(0.55, 0.95)
            a = np.cross(direction, [0.3, 0.2, 1.0])
            a /= np.linalg.norm(a)
            b = np.cross(direction, a)
            heading = direction * np.cos(tilt) + (a * np.cos(spread) + b * np.sin(spread)) * np.sin(tilt)
            heading[2] = abs(heading[2]) * (0.9 if level < 2 else 0.35)
            grow(point, heading, reach * rng.uniform(0.62, 0.80), last * rng.uniform(0.56, 0.70), level + 1)

    def smooth(x):
        x = min(max((x - 0.55) / 0.40, 0), 1)
        return x * x * (3 - 2 * x)

    grow(base, np.float32([-0.10, -0.05, 1.0]), 1.75, 0.150, 0)
    return segments, np.float32(tips)


def tree_mesh(segments, sides=7):
    points, faces, colours = [], [], []
    for a, b, ra, rb in segments:
        axis = b - a
        axis = axis / np.linalg.norm(axis)
        u = np.cross(axis, [0.31, 0.87, 0.21])
        u /= np.linalg.norm(u)
        w = np.cross(axis, u)
        start = sum(len(p) for p in points)
        k = np.linspace(0, 2 * np.pi, sides, endpoint=False)
        around = np.cos(k)[:, None] * u + np.sin(k)[:, None] * w
        points.append(np.concatenate([a - axis * ra * 0.3 + around * ra, b + axis * rb * 0.3 + around * rb]))
        i = np.arange(sides)
        j = (i + 1) % sides
        faces.append(np.stack([start + i, start + j, start + sides + j, start + sides + i], -1))
        colours.append(np.tile(np.float32([0.17, 0.110, 0.078]) * (0.85 + 0.3 * np.random.default_rng(start).random()), (2 * sides, 1)))
    return np.float32(np.concatenate(points)), np.concatenate(faces), np.float32(np.concatenate(colours))


# --- light, camera -----------------------------------------------------------------------------

def equirect(width, height):
    u = (np.arange(width) + 0.5) / width
    v = (np.arange(height) + 0.5) / height
    phi, theta = np.meshgrid((0.5 - u) * 2 * np.pi, (v - 0.5) * np.pi, indexing="xy")
    d = np.stack([np.cos(theta) * np.cos(phi), np.cos(theta) * np.sin(phi), np.sin(theta)], -1)
    return d.reshape(-1, 3).astype(np.float32)


def begin(samples, size):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module="cycles")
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
    scene.cycles.max_bounces = 6
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.view_settings.view_transform = "AgX"

    pixels = land.sky(equirect(2048, 1024))
    image = bpy.data.images.new("sky", 2048, 1024, float_buffer=True)
    image.pixels.foreach_set(np.concatenate([pixels, np.ones((len(pixels), 1), np.float32)], -1).ravel())
    world = bpy.data.worlds.new("world")
    world.use_nodes = True
    scene.world = world
    tree_ = world.node_tree
    background = next(n for n in tree_.nodes if n.type == "BACKGROUND")
    texture = tree_.nodes.new("ShaderNodeTexEnvironment")
    texture.image = image
    tree_.links.new(texture.outputs["Color"], background.inputs["Color"])

    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy, sun.angle, sun.color = 5.2, np.radians(1.4), (1.0, 0.575, 0.285)
    item = bpy.data.objects.new("sun", sun)
    scene.collection.objects.link(item)
    item.rotation_euler = Vector(land.SUN.tolist()).to_track_quat("Z", "Y").to_euler()

    flame = bpy.data.lights.new("lantern", "POINT")
    flame.energy, flame.shadow_soft_size, flame.color = 26, 0.035, (1.0, 0.50, 0.17)
    item = bpy.data.objects.new("lantern", flame)
    scene.collection.objects.link(item)
    item.location = LANTERN.tolist()
    return scene


def look(scene, at, to, fov):
    camera = bpy.data.cameras.new("camera")
    camera.sensor_fit = "VERTICAL"
    camera.angle_y = np.radians(fov)
    camera.clip_end = 2000
    item = bpy.data.objects.new("camera", camera)
    scene.collection.objects.link(item)
    item.location = at
    item.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = item


VIEWS = {
    "hero": ((-0.5, -14.6, 2.25), (0.25, 4.0, 2.55), 33),
    "well": ((0.9, -10.0, 2.5), (2.9, -6.4, 0.35), 34),
    "glacier": ((0.4, 9.5, 2.6), (-4.2, 27, 5.0), 40),
}


def preview(view):
    scene = begin(40, (980, 465))
    floor(900, 1000)
    glacier(900, 300)
    well()
    segments, tips = tree()
    v, f, c = tree_mesh(segments)
    add_mesh("tree", v, f, tone_material("bark"), c)
    glass = bpy.data.materials.new("block")
    glass.use_nodes = True
    bsdf = next(n for n in glass.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.45, 0.80, 0.92, 1)
    bsdf.inputs["Subsurface Weight"].default_value = 0.8
    bsdf.inputs["Subsurface Scale"].default_value = 0.4
    bsdf.inputs["Roughness"].default_value = 0.25
    for i, (x, y, turn) in enumerate(land.slots()):
        if i > 26:
            break
        size = 0.85 + 0.5 * ((i * 7) % 5) / 4
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, land._height_at(x, y) + size * 0.62), rotation=(0, 0, turn), scale=(1.28 * size, 1.10 * size, 1.36 * size))
        bpy.context.object.data.materials.append(glass)
    at, to, fov = VIEWS[view]
    look(scene, at, to, fov)
    scene.render.filepath = os.path.join(OUT, f"preview-{view}.png")
    bpy.ops.render.render(write_still=True)


def bark():
    segments, tips = tree()
    v, f, c = tree_mesh(segments)
    return add_mesh("tree", v, f, tone_material("bark"), c), tips


def bake_target(item, width, height):
    image = bpy.data.images.new("target", width, height, float_buffer=True, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    for material in item.data.materials:
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        material.node_tree.nodes.active = node
    for other in bpy.context.scene.objects:
        other.select_set(False)
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    return image


def write_picture(pixels, width, height, path, quality, cover=None):
    """Light above 1 survives as sqrt(c / RANGE); the page squares it again."""
    import subprocess

    code = np.sqrt(np.clip(pixels / RANGE, 0, 1))
    if cover is not None:
        code = np.concatenate([code, cover], -1)
    code = np.clip(code * 255 + np.random.default_rng(0).uniform(-0.5, 0.5, code.shape) + 0.5, 0, 255).astype(np.uint8)
    code = code.reshape(height, width, -1)[::-1]
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24" if cover is None else "rgba", "-s", f"{width}x{height}", "-i", "pipe:0",
         "-c:v", "libwebp", "-quality", str(quality), "-compression_level", "6", path], input=code.tobytes(), check=True)


def bake(what, samples):
    scene = begin(samples, (64, 64))
    fine = what == "floor"
    items = dict(floor=floor(2000 if fine else 500, 2200 if fine else 560))
    items["glacier"] = glacier(2600, 900) if what == "glacier" else glacier(700, 240)
    items["well"] = well()
    items["tree"], _ = bark()
    item = items[what]
    if what == "well":
        bpy.ops.object.select_all(action="DESELECT")
        item.select_set(True)
        bpy.context.view_layer.objects.active = item
        shrink = item.modifiers.new("shrink", "DECIMATE")
        shrink.ratio = 0.42
        bpy.ops.object.modifier_apply(modifier="shrink")
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=np.radians(62), island_margin=0.0015)
        bpy.ops.object.mode_set(mode="OBJECT")
        print("well has", len(item.data.vertices), "points", len(item.data.polygons), "faces")
        write_well(item)
    width, height = dict(floor=(4096, 4096), glacier=(4096, 1536), well=(2048, 2048))[what]
    if what == "tree":
        return
    image = bake_target(item, width, height)
    scene.render.bake.margin = 6
    bpy.ops.object.bake(type="COMBINED", use_clear=True)
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(-1, 4)[:, :3]
    print("light", pixels.min(), pixels.mean(), np.percentile(pixels, 99.5), pixels.max())
    np.save(os.path.join(OUT, f"{what}.npy"), pixels.astype(np.float16))
    write_picture(pixels, width, height, os.path.join(OUT, f"{what}.webp"), dict(floor=80, glacier=78, well=82)[what])


# --- files for the page ------------------------------------------------------------------------

def to_page(points):
    return np.stack([points[:, 0], points[:, 2], -points[:, 1]], -1)


def packed(points):
    """Sixteen bit positions, one axis after the other, as differences, so that gzip finds the pattern."""
    low, high = points.min(0), points.max(0)
    whole = np.round((points - low) / np.maximum(high - low, 1e-9) * 65535).astype(np.int64)
    step = np.diff(whole, axis=0, prepend=0)
    return dict(low=low.tolist(), high=high.tolist()), (step.T & 0xFFFF).astype(np.uint16).tobytes()


def write_parts(path, header, blobs):
    offset = 0
    for name, blob in blobs:
        header[name] = dict(header.get(name, {}), offset=offset, bytes=len(blob))
        blob += b"\0" * (-len(blob) % 4)
        offset += len(blob)
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    body = len(text).to_bytes(4, "little") + text + b"".join(b + b"\0" * (-len(b) % 4) for _, b in blobs)
    with open(path, "wb") as file:
        file.write(gzip.compress(body, 9, mtime=0))
    print(os.path.basename(path), len(body) // 1024, "KB ->", os.path.getsize(path) // 1024, "KB")


def write_well(item):
    mesh = item.data
    mesh.calc_loop_triangles()
    corner = np.empty(len(mesh.loop_triangles) * 3, np.int32)
    mesh.loop_triangles.foreach_get("loops", corner)
    vertex = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", vertex)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = np.round(uv.reshape(-1, 2) * 65535).astype(np.int64)
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    key = np.stack([vertex.astype(np.int64), uv[:, 0], uv[:, 1]], -1)[corner]
    unique, index = np.unique(key, axis=0, return_inverse=True)
    order = np.argsort(np.unique(index.ravel(), return_index=True)[1])
    rank = np.empty(len(order), np.int64)
    rank[order] = np.arange(len(order))
    unique, index = unique[order], rank[index.ravel()]
    points = to_page(co.reshape(-1, 3)[unique[:, 0]])
    place, blob = packed(points)
    skin = np.diff(unique[:, 1:], axis=0, prepend=0)
    header = dict(points=dict(place, count=len(points)), skin={}, faces=dict(count=len(index)))
    write_parts(os.path.join(OUT, "well.bin"), header, [
        ("points", blob), ("skin", (skin.T & 0xFFFF).astype(np.uint16).tobytes()),
        ("faces", np.diff(index, prepend=0).astype(np.int32).tobytes()),
    ])


def layout():
    columns, rows = 380, 420
    x, y = land.floor_grid(columns, rows)
    h, *_ = land.ground(x, y)
    cover = land.smoothstep(-0.25, 0.45, land.snow_line(x, y))
    floor_place, floor_blob = packed(to_page(np.stack([x, y, h], -1)))
    wide, tall = 420, 130
    points, _, _ = land.glacier_grid(wide, tall)
    ice_place, ice_blob = packed(to_page(points))

    begin(96, (64, 64))
    floor(500, 560)
    glacier(700, 240)
    item, tips = bark()
    shade = item.data.color_attributes.new("light", "FLOAT_COLOR", "POINT")
    item.data.color_attributes.active_color = shade
    for other in bpy.context.scene.objects:
        other.select_set(False)
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.bake(type="COMBINED", target="VERTEX_COLORS")
    light = np.empty(len(item.data.vertices) * 4, np.float32)
    shade.data.foreach_get("color", light)
    light = np.sqrt(np.clip(light.reshape(-1, 4)[:, :3] / RANGE, 0, 1))
    co = np.empty(len(item.data.vertices) * 3, np.float32)
    item.data.vertices.foreach_get("co", co)
    bark_place, bark_blob = packed(to_page(co.reshape(-1, 3)))
    loops = np.empty(len(item.data.loops), np.int32)
    item.data.loops.foreach_get("vertex_index", loops)

    rng = np.random.default_rng(12)
    high = tips[tips[:, 2] > tips[:, 2].max() - 1.7]
    leaves = high[rng.integers(0, len(high), 5200)] + rng.normal(0, 1, (5200, 3)) * [0.23, 0.23, 0.075]

    level = land.water_level(land.PATH)
    width = land.stream_width(np.linspace(0, 1, len(land.PATH)))
    stream = [[round(float(v), 3) for v in (p[0], z, -p[1], w)] for p, z, w in zip(land.PATH, level, width)]
    places = [[round(float(v), 3) for v in (sx, land._height_at(sx, sy), -sy, turn)] for sx, sy, turn in land.slots()]

    grass = rng.uniform([-6, -13], [9, 1.5], (52000, 2)).astype(np.float32)
    d, t = land.along_stream(grass[:, 0], grass[:, 1])
    w = land.stream_width(t)
    to_well = np.hypot(grass[:, 0] - land.WELL[0], grass[:, 1] - land.WELL[1])
    clump = np.clip(0.5 + 1.3 * noise(land.flat(grass[:, 0], grass[:, 1], 0.55), 66), 0, 1)
    chance = (np.exp(-(((d - w * 1.05) / 0.55) ** 2)) + 0.85 * np.exp(-(((to_well - 1.45) / 0.9) ** 2))) * clump
    good = (rng.random(len(grass)) < chance * 0.9) & (d > w * 0.82) & (to_well > 1.12) & (land.snow_line(grass[:, 0], grass[:, 1]) < -0.4)
    grass = grass[good][:9000]
    gz = land.ground(grass[:, 0], grass[:, 1])[0]
    order = np.argsort(np.minimum(np.hypot(grass[:, 0] - land.WELL[0], grass[:, 1] - land.WELL[1]), 0.9 + d[good][:9000] * 2) + rng.random(len(grass)) * 2.2)
    blades = to_page(np.stack([grass[:, 0], grass[:, 1], gz], -1))[order]
    grass_place, grass_blob = packed(blades)
    leaf_place, leaf_blob = packed(to_page(np.float32(leaves)))

    header = dict(
        floor=dict(floor_place, columns=columns, rows=rows), floorSnow={},
        glacier=dict(ice_place, columns=wide, rows=tall),
        bark=dict(bark_place, count=len(co) // 3), barkLight={}, barkFaces=dict(count=len(loops)),
        leaves=dict(leaf_place, count=len(leaves)), grass=dict(grass_place, count=len(blades)),
        stream=stream, slots=places, sun=[round(float(v), 4) for v in (land.SUN[0], land.SUN[2], -land.SUN[1])],
        wellAt=[float(land.WELL[0]), 0.0, -float(land.WELL[1])], wellRadius=land.WELL_RADIUS,
        lantern=[round(float(v), 3) for v in (LANTERN[0], LANTERN[2], -LANTERN[1])], range=RANGE,
    )
    write_parts(os.path.join(OUT, "valley.bin"), header, [
        ("floor", floor_blob), ("floorSnow", (cover * 255 + 0.5).astype(np.uint8).tobytes()),
        ("glacier", ice_blob), ("bark", bark_blob),
        ("barkLight", (light * 255 + 0.5).astype(np.uint8).tobytes()),
        ("barkFaces", np.diff(loops.astype(np.int64), prepend=0).astype(np.int32).tobytes()),
        ("leaves", leaf_blob), ("grass", grass_blob),
    ])
    print(len(places), "places,", len(blades), "blades,", len(co) // 3, "bark points")


def mountains():
    """Far ranges as one ring of ground: high and white on the cold side, low and bare towards the sun."""
    columns, rows = 2400, 420
    a = np.linspace(0, 2 * np.pi, columns)
    r = 85 * (900 / 85) ** np.linspace(0, 1, rows)
    ga, gr = np.meshgrid(a, r, indexing="xy")
    x, y = (np.cos(ga) * gr).ravel().astype(np.float32), (np.sin(ga) * gr).ravel().astype(np.float32)
    away = gr.ravel().astype(np.float32)
    sun = np.arctan2(land.SUN[1], land.SUN[0])
    turn = np.abs((ga.ravel() - sun + np.pi) % (2 * np.pi) - np.pi)
    cold = land.smoothstep(0.35, 1.65, turn).astype(np.float32)
    p = np.stack([x / 150, y / 150, np.zeros_like(x)], -1)
    ridge = np.zeros(len(x), np.float32)
    size, weight = 1.0, np.ones(len(x), np.float32)
    for i in range(7):
        n = 1 - np.sqrt(noise(p * 2.03**i + 11.3, 200 + i) ** 2 + 0.012)
        n = n**1.7 * weight
        ridge += n * size
        weight = np.clip(n * 1.7, 0, 1)
        size *= 0.43
    rise = land.smoothstep(105, 420, away)
    h = -6 + rise * (cold * (96 * np.maximum(ridge - 0.45, 0) ** 1.15) + (1 - cold) * (13 * ridge + 10 * land.smoothstep(0.95, 1.05, ridge)))
    h += land.smoothstep(420, 900, away) * cold * 34 * ridge
    slope = np.gradient(h.reshape(rows, columns), axis=1).ravel() / np.maximum(away * (2 * np.pi / columns), 0.1)
    fall = np.gradient(h.reshape(rows, columns), axis=0).ravel() / np.gradient(gr, axis=0).ravel()
    steep = np.sqrt(slope**2 + fall**2)
    cover = land.smoothstep(2.1, 1.15, steep + 0.35 * fractal(p * 9, 3, 230)) * land.smoothstep(0.15, 0.6, cold)
    rock = np.float32([0.105, 0.105, 0.120]) * cold[:, None] + np.float32([0.30, 0.165, 0.105]) * (1 - cold[:, None])
    tone = rock * (1 - cover[:, None]) + np.float32([0.78, 0.85, 0.93]) * cover[:, None]
    points = np.stack([x, y, h], -1)
    return add_mesh("range", points, grid_faces(columns, rows), tone_material("range", 0, 0.8, 0.6), np.clip(tone, 0, 1).astype(np.float32))


def panorama(again=True):
    """The ranges are a picture, the open sky above them is drawn by the page. Fog and mirrors use a small copy of both."""
    width, height = 4096, 2048
    scene = begin(96, (width, height))
    mountains()
    camera = bpy.data.cameras.new("camera")
    camera.type = "PANO"
    camera.panorama_type = "EQUIRECTANGULAR"
    camera.clip_end = 3000
    item = bpy.data.objects.new("camera", camera)
    scene.collection.objects.link(item)
    item.location = (0, -4, 3)
    item.rotation_euler = (np.pi / 2, 0, -np.pi / 2)
    scene.camera = item
    scene.render.film_transparent = True
    scene.render.use_border = True
    scene.render.border_min_x, scene.render.border_max_x = 0, 1
    scene.render.border_min_y, scene.render.border_max_y = 0.44, 0.68
    scene.view_settings.view_transform = "Raw"
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "16"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = os.path.join(OUT, "range.exr")
    if again or not os.path.exists(scene.render.filepath):
        bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(os.path.join(OUT, "range.exr"))
    front = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(front)
    front = front.reshape(-1, 4)
    away = equirect(width, height)
    behind = land.sky(away)
    horizon = away.copy()
    horizon[:, 2] = 0.045
    horizon /= np.linalg.norm(horizon, axis=1)[:, None]
    haze = land.sky(horizon)
    alpha = front[:, 3:4]
    thick = 0.34 + 0.30 * np.clip(1 - away[:, 2:3] / 0.16, 0, 1)
    ranges = front[:, :3] * (1 - thick) + haze * alpha * thick
    whole = behind * (1 - alpha) + ranges
    # colour is carried a little past the edge, so that filtering does not pull in black
    solid = ranges / np.maximum(alpha, 1e-3)
    solid = np.where(alpha > 0.02, solid, haze)
    band = slice(int(height * 0.47) * width, int(height * 0.67) * width)
    write_picture(solid[band], width, len(solid[band]) // width, os.path.join(OUT, "range.webp"), 88, alpha[band])
    small = whole.reshape(height, width, 3).reshape(512, 4, 1024, 4, 3).mean((1, 3)).reshape(-1, 3)
    write_picture(small, 1024, 512, os.path.join(OUT, "sky-small.webp"), 80)


if __name__ == "__main__":
    what, *rest = sys.argv[sys.argv.index("--") + 1 :]
    started = time.time()
    if what == "preview":
        preview(rest[0] if rest else "hero")
    elif what == "sky":
        panorama("again" in rest)
    elif what == "bake":
        bake(rest[0], int(rest[1]) if len(rest) > 1 else 256)
    elif what == "layout":
        layout()
    print(f"done in {time.time() - started:.0f} s")
