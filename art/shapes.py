"""Signed distance shapes on a voxel grid, and a surface net that turns them into a mesh.

Everything works on (N, 3) arrays so a whole creature can be written as one function.
"""
import numpy as np


def length(p):
    return np.sqrt((p * p).sum(-1))


def smooth_min(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b + (a - b) * h - k * h * (1.0 - h)


def smooth_max(a, b, k):
    return -smooth_min(-a, -b, k)


def rotation(x=0.0, y=0.0, z=0.0):
    """Degrees, applied x first, then y, then z."""
    x, y, z = np.radians([x, y, z])
    rx = np.array([[1, 0, 0], [0, np.cos(x), -np.sin(x)], [0, np.sin(x), np.cos(x)]])
    ry = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
    rz = np.array([[np.cos(z), -np.sin(z), 0], [np.sin(z), np.cos(z), 0], [0, 0, 1]])
    return rz @ ry @ rx


def into(p, centre, turn=None):
    """World points in the local frame of a part."""
    q = p - np.asarray(centre, dtype=np.float32)
    return q if turn is None else q @ turn.astype(np.float32)


def ellipsoid(p, centre, radii, turn=None):
    q = into(p, centre, turn)
    r = np.asarray(radii, dtype=np.float32)
    k0 = length(q / r)
    k1 = length(q / (r * r))
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)


def limb(p, a, b, ra, rb):
    """A capsule that tapers from ra to rb."""
    a = np.asarray(a, dtype=np.float32)
    b = np.asarray(b, dtype=np.float32)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0.0, 1.0)
    return length(p - a - t[:, None] * ab) - (ra + (rb - ra) * t)


def surface(distance, low, high, step):
    """Naive surface nets. Returns vertices and quads of distance == 0."""
    axes = [np.arange(low[i], high[i] + step, step, dtype=np.float32) for i in range(3)]
    shape = tuple(len(a) for a in axes)
    field = np.empty(shape, dtype=np.float32)
    yy, zz = np.meshgrid(axes[1], axes[2], indexing="ij")
    flat = np.stack([np.zeros(yy.size, np.float32), yy.ravel(), zz.ravel()], -1)
    for i, x in enumerate(axes[0]):
        flat[:, 0] = x
        field[i] = distance(flat).reshape(shape[1:])

    inside = field < 0
    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    cell = tuple(n - 1 for n in shape)

    def at(array, c):
        return array[c[0] : c[0] + cell[0], c[1] : c[1] + cell[1], c[2] : c[2] + cell[2]]

    count = sum(at(inside, c).astype(np.int8) for c in corners)
    mixed = (count > 0) & (count < 8)
    index = np.full(cell, -1, dtype=np.int64)
    index[mixed] = np.arange(mixed.sum())

    total = np.zeros((int(mixed.sum()), 3), np.float32)
    hits = np.zeros(int(mixed.sum()), np.float32)
    edges = [(a, b) for a in corners for b in corners if sum(b) - sum(a) == 1 and all(x <= y for x, y in zip(a, b))]
    for a, b in edges:
        fa, fb = at(field, a)[mixed], at(field, b)[mixed]
        crossing = (fa < 0) != (fb < 0)
        t = np.where(crossing, fa / np.where(crossing, fa - fb, 1.0), 0.0)
        point = np.asarray(a, np.float32) + t[:, None] * (np.asarray(b, np.float32) - np.asarray(a, np.float32))
        total += np.where(crossing[:, None], point, 0.0)
        hits += crossing
    grid = np.stack(np.nonzero(mixed), -1).astype(np.float32)
    vertices = (grid + total / hits[:, None]) * step + np.asarray(low, np.float32)

    quads = []
    for axis in range(3):
        u, v = [(1, 2), (2, 0), (0, 1)][axis]
        start = [slice(1, n - 1) for n in shape]
        start[axis] = slice(0, shape[axis] - 1)
        after = list(start)
        after[axis] = slice(1, shape[axis])
        first, second = inside[tuple(start)], inside[tuple(after)]
        base = np.stack(np.nonzero(first != second), -1) + [s.start for s in start]
        flip = first[first != second]

        def neighbour(du, dv):
            c = base.copy()
            c[:, u] -= du
            c[:, v] -= dv
            return index[c[:, 0], c[:, 1], c[:, 2]]

        ring = np.stack([neighbour(1, 1), neighbour(0, 1), neighbour(0, 0), neighbour(1, 0)], -1)
        ring[~flip] = ring[~flip][:, ::-1]
        quads.append(ring)
    return vertices, np.concatenate(quads)


def noise(p, seed=0):
    """Value noise in [-1, 1] with smooth interpolation."""
    cell = np.floor(p).astype(np.int64)
    f = p - cell
    f = f * f * (3 - 2 * f)
    out = np.zeros(len(p), np.float32)
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1):
                h = (cell[:, 0] + i) * 374761393 + (cell[:, 1] + j) * 668265263 + (cell[:, 2] + k) * 2147483647 + seed * 144665
                h = (h ^ (h >> 13)) * 1274126177 & 0x7FFFFFFF
                h = (h ^ (h >> 16)) & 0xFFFF
                w = (f[:, 0] if i else 1 - f[:, 0]) * (f[:, 1] if j else 1 - f[:, 1]) * (f[:, 2] if k else 1 - f[:, 2])
                out += w * (h / 32767.5 - 1.0)
    return out


def fractal(p, octaves=4, seed=0):
    total = np.zeros(len(p), np.float32)
    size = 1.0
    for i in range(octaves):
        total += size * noise(p * 2.0**i, seed + i * 17)
        size *= 0.5
    return total
