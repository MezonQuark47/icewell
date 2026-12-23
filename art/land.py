"""The valley as arrays: where the stream runs, how high the ground is, where the ice stands.

x to the right, y away from the viewer, z up, in metres. The glacier is at the back left, the dry
land with the well at the front right.
"""
import numpy as np

from shapes import fractal, noise

SUN = np.float32([0.90, 0.30, 0.25])
SUN /= np.linalg.norm(SUN)

WELL = np.float32([2.55, -5.90])
WELL_RADIUS = 0.80

STREAM = np.float32([
    (-7.0, 33.0), (-5.0, 27.5), (-2.4, 22.0), (0.4, 17.4), (-0.6, 12.6), (-2.6, 8.4), (-2.3, 4.0),
    (0.1, 1.0), (1.15, -1.7), (0.55, -3.9), (1.55, -5.40), (2.55, -5.90),
])

GLACIER = np.float32([(-34, -8), (-24, 7), (-17.5, 17), (-10.5, 24.5), (-3, 29.0), (6, 31.5), (14, 35), (22, 41), (30, 50)])
GLACIER_TOP = np.float32([13, 15.5, 15.0, 13.2, 12.2, 9.4, 6.2, 3.4, 1.6])


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def spline(points, count):
    """Centripetal enough for our purposes: Catmull-Rom, resampled to equal steps."""
    p = np.concatenate([[2 * points[0] - points[1]], points, [2 * points[-1] - points[-2]]])
    t = np.linspace(0, len(points) - 1 - 1e-6, count * 8)
    i, f = t.astype(int), (t % 1)[:, None]
    a, b, c, d = p[i], p[i + 1], p[i + 2], p[i + 3]
    dense = 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f**2 + (3 * b - a - 3 * c + d) * f**3)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(dense, axis=0), axis=1))])
    at = np.linspace(0, run[-1], count)
    return np.stack([np.interp(at, run, dense[:, k]) for k in range(points.shape[1])], -1).astype(np.float32)


PATH = spline(STREAM, 200)


def stream_width(t):
    return 0.62 + 0.38 * np.sin(np.pi * np.clip(t * 1.1, 0, 1)) - 0.22 * smoothstep(0.90, 1.0, t)


def along_stream(x, y):
    """Distance to the middle of the stream and how far along it that is, 0 at the glacier, 1 at the well."""
    p = np.stack([x, y], -1).astype(np.float32)
    best = np.full(len(p), 1e9, np.float32)
    where = np.zeros(len(p), np.float32)
    a, b = PATH[:-1], PATH[1:]
    for i in range(len(a)):
        ab = b[i] - a[i]
        t = np.clip(((p - a[i]) @ ab) / (ab @ ab), 0, 1)
        q = p - a[i] - t[:, None] * ab
        d = (q * q).sum(-1)
        closer = d < best
        best[closer] = d[closer]
        where[closer] = (i + t[closer]) / len(a)
    return np.sqrt(best), where


def flat(x, y, scale, z=0.0):
    return np.stack([x / scale, y / scale, np.full(len(x), z, np.float32)], -1).astype(np.float32)


def slots():
    """Where blocks of ice can stand, best places first: x, y, turn in radians."""
    chosen = [(-3.75, -3.4), (-6.2, -0.6), (3.6, 2.6), (-5.6, 3.6), (1.9, 5.6), (-8.6, 2.6)]
    rng = np.random.default_rng(11)
    tries = rng.random((14000, 2)) * [28, 27] + [-15, -1.0]
    d, t = along_stream(tries[:, 0], tries[:, 1])
    wall = spline(GLACIER, 160)
    gap = np.sqrt(((tries[:, None] - wall[None]) ** 2).sum(-1)).min(1)
    inside = tries[:, 1] - np.interp(tries[:, 0], wall[:, 0], wall[:, 1])
    line = snow_line(tries[:, 0], tries[:, 1])
    fits = (d > stream_width(t) + 1.70) & (gap > 2.9) & (inside < 0) & (line > 1.3)
    for x, y in tries[fits]:
        if len(chosen) == 72:
            break
        room = 2.75 if y < 5 else 2.25
        if min((x - a) ** 2 + (y - b) ** 2 for a, b in chosen) > room**2:
            chosen.append((x, y))
    first, rest = chosen[:6], chosen[6:]
    rest.sort(key=lambda p: np.hypot(p[0] + 0.4, p[1] + 13.5) + 0.25 * abs(p[0]))
    out = []
    for i, (x, y) in enumerate(first + rest):
        to_viewer = np.arctan2(-0.4 - x, -13.5 - y)
        out.append((x, y, float(np.pi - to_viewer) % (2 * np.pi) - np.pi + rng.normal(0, 0.16)))
    return np.float32(out)


def snow_line(x, y):
    """Positive where snow lies, about a metre of transition."""
    wander = 1.5 * fractal(flat(x, y, 5.5, 3.1), 3, 5) + 0.35 * noise(flat(x, y, 0.9, 1.7), 9)
    return 0.62 * y - 0.42 * x + 0.9 + wander


STONES = None


def stones():
    global STONES
    if STONES is None:
        rng = np.random.default_rng(4)
        n = 1500
        x, y = rng.uniform(-13, 17, n), rng.uniform(-17, 18, n)
        d, t = along_stream(x, y)
        w = stream_width(t)
        warm = smoothstep(1.5, -1.5, snow_line(x, y))
        chance = 0.75 * np.exp(-(((d - w - 0.25) / 0.55) ** 2)) + 0.22 * warm + 0.05
        keep = (rng.random(n) < chance) & (np.hypot(x - WELL[0], y - WELL[1]) > 1.45)
        r = np.clip(rng.lognormal(-2.0, 0.62, n), 0.05, 0.46)
        r = np.where(d < w, np.minimum(r, 0.16), r)
        STONES = np.stack([x, y, r, rng.random(n), rng.uniform(0.55, 1.0, n), rng.uniform(0, np.pi, n)], -1)[keep].astype(np.float32)
    return STONES


def ground(x, y, detail=True):
    """Height, colour and snow cover for points of the valley floor."""
    x, y = x.astype(np.float32), y.astype(np.float32)
    d, t = along_stream(x, y)
    w = stream_width(t)
    away = smoothstep(0.4, 5.0, d - w)

    h = 0.052 * np.maximum(y + 4.5, 0) - 0.012 * np.maximum(-4.5 - y, 0)
    h += 4.6 * smoothstep(-7.0, -27.0, x) + 1.1 * smoothstep(8.0, 34.0, x)
    h += away * (0.42 * fractal(flat(x, y, 7.5), 3, 1) + 0.13 * fractal(flat(x, y, 1.9), 3, 2))

    line = snow_line(x, y)
    snow = smoothstep(-0.25, 0.45, line)
    drift = 0.17 * smoothstep(-0.15, 1.4, line)
    ripple = 0.030 * noise(np.stack([x * 1.1 + y * 0.35, y * 4.6 - x * 1.2, np.zeros_like(x)], -1), 21)
    h += drift + ripple * snow * away

    # the bed, a lip of ice or gravel on both sides
    bed = np.exp(-((np.maximum(d - w * 0.55, 0) / (w * 0.42)) ** 2))
    h -= bed * (0.40 + 0.05 * noise(flat(x, y, 0.55), 31))
    h += 0.045 * np.exp(-(((d - w * 1.25) / 0.16) ** 2)) * (0.5 + 0.5 * noise(flat(x, y, 0.4), 33))

    # a level place for the well
    to_well = np.hypot(x - WELL[0], y - WELL[1])
    level = smoothstep(2.4, 1.15, to_well) * (1 - 0.92 * bed)
    h = h * (1 - level) + 0.02 * level

    for sx, sy, _ in slots():
        r = np.hypot(x - sx, y - sy)
        if (r < 1.9).any():
            pad = smoothstep(1.7, 0.85, r)
            centre = float(np.interp(0.0, [0], [_height_at(sx, sy)]))
            h = h * (1 - pad) + centre * pad

    stone = np.zeros(len(x), np.float32)
    shade = np.zeros(len(x), np.float32)
    if detail:
        for sx, sy, r, tone, squash, turn in stones():
            near = np.abs(x - sx) + np.abs(y - sy) < r * 2.4
            if not near.any():
                continue
            dx, dy = x[near] - sx, y[near] - sy
            a = (dx * np.cos(turn) + dy * np.sin(turn)) / r
            b = (-dx * np.sin(turn) + dy * np.cos(turn)) / (r * squash)
            q = np.sqrt(a * a + b * b) + 0.16 * noise(np.stack([dx / r * 1.3 + sx * 9, dy / r * 1.3, np.full(len(dx), sy)], -1), 41)
            bump = r * 0.62 * np.sqrt(np.clip(1 - q * q, 0, 1)) - 0.03
            old = stone[near]
            higher = bump > old
            old[higher] = bump[higher]
            stone[near] = old
            tones = shade[near]
            tones[higher] = tone
            shade[near] = tones
    h += stone

    sand = np.float32([0.560, 0.315, 0.165])
    clay = np.float32([0.330, 0.150, 0.075])
    mix = np.clip(0.5 + 0.55 * fractal(flat(x, y, 3.2), 4, 61), 0, 1)[:, None]
    earth = clay * (1 - mix) + sand * mix
    wet = np.exp(-((np.maximum(d - w * 0.9, 0) / 0.42) ** 2)) + 0.55 * np.exp(-(((line + 0.35) / 0.45) ** 2))
    earth *= (1 - 0.62 * np.clip(wet, 0, 1))[:, None]
    white = np.float32([0.80, 0.865, 0.93])
    colour = earth * (1 - snow[:, None]) + white * snow[:, None]

    rock = np.float32([0.265, 0.215, 0.185]) * (0.55 + 0.9 * shade[:, None])
    on = smoothstep(0.004, 0.03, stone)[:, None]
    dusted = snow * smoothstep(0.35, 0.75, stone / 0.3)
    colour = colour * (1 - on) + (rock * (1 - dusted[:, None]) + white * dusted[:, None]) * on
    under = bed[:, None] * smoothstep(0.0, 0.5, bed)[:, None]
    gravel = np.float32([0.155, 0.150, 0.140]) * (0.8 + 0.5 * noise(flat(x, y, 0.09), 71)[:, None])
    icy = np.float32([0.26, 0.47, 0.56])
    cold = smoothstep(0.0, 4.0, line)[:, None]
    colour = colour * (1 - under) + (gravel * (1 - cold) + icy * cold) * under
    whole = np.maximum(np.maximum(snow, on[:, 0]), smoothstep(0.15, 0.6, bed))
    return h.astype(np.float32), np.clip(colour, 0, 1).astype(np.float32), whole.astype(np.float32), bed.astype(np.float32)


_heights = {}


def _height_at(x, y):
    """Height without stones, pads or the well: what a block of ice settles on."""
    key = (round(float(x), 3), round(float(y), 3))
    if key not in _heights:
        px, py = np.float32([x]), np.float32([y])
        d, t = along_stream(px, py)
        away = smoothstep(0.4, 5.0, d - stream_width(t))
        h = 0.052 * np.maximum(py + 4.5, 0) - 0.012 * np.maximum(-4.5 - py, 0)
        h += 4.6 * smoothstep(-7.0, -27.0, px) + 1.1 * smoothstep(8.0, 34.0, px)
        h += away * (0.42 * fractal(flat(px, py, 7.5), 3, 1) + 0.13 * fractal(flat(px, py, 1.9), 3, 2))
        _heights[key] = float(h[0] + 0.17 * smoothstep(-0.15, 1.4, snow_line(px, py))[0])
    return _heights[key]


def floor_grid(columns, rows):
    """Points of the valley floor, close together where the camera goes."""
    u, v = np.linspace(-1, 1, columns), np.linspace(0, 1, rows)
    x = 34 * np.sinh(2.3 * u) / np.sinh(2.3)
    low, high = np.arcsinh(-19 / 9.0), np.arcsinh(47 / 9.0)
    y = -3 + 9 * np.sinh(low + (high - low) * v)
    gx, gy = np.meshgrid(x, y, indexing="xy")
    return gx.ravel().astype(np.float32), gy.ravel().astype(np.float32)


def glacier_grid(columns, rows):
    """The front of the glacier: towers of ice with cracks between them, folding back into a snowy top."""
    u = np.linspace(0, 1, columns)
    v = np.linspace(0, 1, rows)
    foot = np.stack([np.interp(u, np.linspace(0, 1, 400), spline(GLACIER, 400)[:, k]) for k in (0, 1)], -1)
    top = np.interp(u, np.linspace(0, 1, 400), spline(np.stack([GLACIER_TOP, GLACIER_TOP], -1), 400)[:, 0])
    side = np.gradient(foot, axis=0)
    side /= np.linalg.norm(side, axis=1)[:, None]
    out = np.stack([side[:, 1], -side[:, 0]], -1)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(foot, axis=0), axis=1))])

    s = np.repeat(run[None], rows, 0).ravel().astype(np.float32)
    vv = np.repeat(v[:, None], columns, 1).ravel().astype(np.float32)
    tt = np.repeat(top[None], rows, 0).ravel().astype(np.float32)
    face = np.clip(vv / 0.80, 0, 1)
    back = np.clip((vv - 0.80) / 0.20, 0, 1)
    z = face * tt

    # columns split by deep cracks, broken again into smaller facets, everything bent out of line
    plane = np.stack([s, z, np.zeros_like(s)], -1)
    bent_s = s + 1.15 * fractal(plane / np.float32([4.2, 6.0, 1]), 4, 31) + 0.10 * z
    bent_z = z + 1.80 * fractal(plane / np.float32([3.4, 5.0, 1]), 4, 37)
    towers, edge, tilt = _cells(bent_s / 2.3, bent_z / 13.0, 3)
    slabs, slab_edge, slab_tilt = _cells(bent_s / 1.25 + 7.3, bent_z / 3.1, 8)
    chips, chip_edge, chip_tilt = _cells(bent_s / 0.46, bent_z / 1.05 + 3.7, 14)
    flute = 1 - np.abs(noise(np.stack([bent_s / 0.62, bent_z / 5.5, np.zeros_like(s)], -1), 19)) * 2
    push = 3.1 * towers + 1.35 * tilt + 0.95 * slabs + 0.80 * slab_tilt + 0.20 * chips + 0.24 * chip_tilt + 0.16 * flute
    crack = np.exp(-((edge / 0.045) ** 2))
    split = np.exp(-((slab_edge / 0.035) ** 2)) * np.clip(0.5 + 1.4 * noise(plane / 3.3, 44), 0, 1)
    push -= 1.7 * crack + 0.45 * split
    push += 0.55 * fractal(plane / np.float32([2.6, 2.0, 1]), 5, 12)
    lean = 2.2 * face**1.6
    spire = np.clip(edge / 0.35, 0, 1)
    crown = 3.3 * (towers - 0.55) + 1.5 * (slabs - 0.5) + 1.3 * (spire - 0.6) + 0.5 * tilt
    z = z + crown * smoothstep(0.45, 1.0, face) * (0.35 + 0.65 * smoothstep(2.0, 11.0, tt)) * (1 - 0.92 * smoothstep(0.0, 0.16, back))

    # the mouth the stream comes out of
    mouth_s = run[np.argmin(np.hypot(foot[:, 0] + 4.9, foot[:, 1] - 28.0))]
    arch = np.sqrt(((s - mouth_s) / 2.3) ** 2 + (z / 2.7) ** 2) + 0.10 * noise(np.stack([s, z, np.zeros_like(s)], -1), 77)
    cave = smoothstep(1.08, 0.80, arch)
    push = push * (1 - cave) - 5.2 * cave

    depth = back * 26
    move = push * (1 - smoothstep(0.0, 0.30, back)) - lean - depth
    fx = np.repeat(foot[None], rows, 0).reshape(-1, 2)
    ox = np.repeat(out[None], rows, 0).reshape(-1, 2)
    xy = fx + ox * move[:, None]
    z = z - 0.5 + back * 1.4 + 0.25 * back * fractal(flat(xy[:, 0], xy[:, 1], 6.0), 3, 15)

    hollow = np.clip(0.90 * crack + 0.75 * split + 0.55 * (1 - towers) + 0.35 * (1 - slabs) - 0.18 + 0.25 * fractal(plane / 1.7, 3, 63), 0, 1)
    pale = np.float32([0.70, 0.835, 0.89])
    deep = np.float32([0.030, 0.225, 0.375])
    colour = pale * (1 - hollow[:, None]) + deep * hollow[:, None]
    strata = noise(np.stack([s / 14, (z + 0.05 * s) / 0.42, np.zeros_like(s)], -1), 88)
    bands = 0.16 * strata + 0.10 * noise(np.stack([s / 6, z / 0.11, np.zeros_like(s)], -1), 89)
    dirt = 0.35 * smoothstep(1.6, 0.0, z) * np.clip(0.5 + noise(np.stack([s / 0.7, z / 0.5, np.zeros_like(s)], -1), 91), 0, 1)
    colour = colour * (1 + bands)[:, None] * (1 - dirt)[:, None]
    colour = colour * (1 - cave[:, None]) + np.float32([0.012, 0.115, 0.200]) * cave[:, None]
    cover = smoothstep(0.02, 0.10, back)[:, None]
    colour = colour * (1 - cover) + np.float32([0.80, 0.865, 0.93]) * cover
    points = np.concatenate([xy, z[:, None]], -1).astype(np.float32)
    return points, np.clip(colour, 0, 1).astype(np.float32), (cover[:, 0]).astype(np.float32)


def _cells(a, b, seed):
    """Voronoi on a plane: a random value per cell, distance to its edge, and a slope across it."""
    ca, cb = np.floor(a).astype(np.int64), np.floor(b).astype(np.int64)
    first = np.full(len(a), 9.0, np.float32)
    second = np.full(len(a), 9.0, np.float32)
    value = np.zeros(len(a), np.float32)
    slope = np.zeros(len(a), np.float32)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            ia, ib = ca + i, cb + j
            h = _hash(ia, ib, seed)
            px, py = ia + 0.15 + 0.7 * h[0], ib + 0.15 + 0.7 * h[1]
            da, db = a - px, b - py
            d = np.sqrt(da * da + db * db)
            closer = d < first
            second = np.where(closer, first, np.minimum(second, d))
            value = np.where(closer, h[2], value)
            slope = np.where(closer, da * (h[3] - 0.5) * 2 + db * (h[4] - 0.5) * 2, slope)
            first = np.where(closer, d, first)
    return value.astype(np.float32), (second - first).astype(np.float32), slope.astype(np.float32)


def _hash(a, b, seed):
    out = []
    for k in range(5):
        h = a * 374761393 + b * 668265263 + (seed * 31 + k) * 982451653
        h = (h ^ (h >> 13)) * 1274126177 & 0x7FFFFFFF
        h = (h ^ (h >> 16)) & 0xFFFF
        out.append((h / 65535.0).astype(np.float32))
    return out


def sky(direction):
    """Colour of the sky for unit directions, linear light. One sunset, warm on the right, blue on the left."""
    z = direction[:, 2]
    flat_sun = SUN[:2] / np.linalg.norm(SUN[:2])
    side = direction[:, :2] / np.maximum(np.linalg.norm(direction[:, :2], axis=1), 1e-5)[:, None]
    toward = np.clip(side @ flat_sun, -1, 1) * 0.5 + 0.5
    up = np.clip(z, 0, 1)

    def ramp(stops, x):
        xs = [s[0] for s in stops]
        return np.stack([np.interp(x, xs, [s[1][k] for s in stops]) for k in range(3)], -1)

    cold = ramp([(0.00, (0.265, 0.335, 0.430)), (0.05, (0.270, 0.355, 0.470)), (0.14, (0.155, 0.285, 0.420)), (0.34, (0.050, 0.150, 0.275)), (0.70, (0.016, 0.062, 0.135)), (1.0, (0.010, 0.040, 0.095))], up)
    warm = ramp([(0.00, (1.45, 0.590, 0.225)), (0.05, (1.30, 0.620, 0.285)), (0.13, (0.830, 0.545, 0.375)), (0.26, (0.260, 0.375, 0.420)), (0.50, (0.050, 0.165, 0.270)), (1.0, (0.010, 0.040, 0.095))], up)
    pull = smoothstep(0.32, 1.0, toward)[:, None]
    colour = cold * (1 - pull) + warm * pull

    q = np.stack([direction[:, 0] / (z + 0.16), direction[:, 1] / (z + 0.16), np.zeros_like(z)], -1).astype(np.float32)
    streak = fractal(np.stack([q[:, 0] * 0.55 + q[:, 1] * 0.22, q[:, 1] * 1.9 - q[:, 0] * 0.5, q[:, 2]], -1), 6, 51)
    veil = fractal(q * 0.8, 5, 57)
    cloud = smoothstep(0.10, 0.95, streak + 0.45 * veil) * smoothstep(0.03, 0.12, z) * smoothstep(0.95, 0.30, z)
    lit = np.float32([1.30, 0.62, 0.40]) * pull + np.float32([0.34, 0.41, 0.50]) * (1 - pull)
    colour = colour * (1 - 0.55 * cloud[:, None]) + lit * (0.55 * cloud * smoothstep(0.9, 0.0, up))[:, None]

    glow = np.clip(direction @ SUN, 0, 1)
    colour = colour + np.float32([1.5, 0.75, 0.32]) * (0.42 * glow**9 + 1.9 * glow**90)[:, None]
    ground_colour = np.float32([0.20, 0.17, 0.17]) * (1 - pull) + np.float32([0.42, 0.22, 0.12]) * pull
    below = smoothstep(0.0, -0.06, z)[:, None]
    return (colour * (1 - below) + ground_colour * below).astype(np.float32)


def water_level(points):
    """Height of the water along the stream. It only ever runs down."""
    x, y = points[:, 0], points[:, 1]
    level = 0.052 * np.maximum(y + 4.5, 0) + 0.17 * smoothstep(-0.15, 1.4, snow_line(x, y)) - 0.23
    level = np.minimum.accumulate(level)
    kernel = np.ones(9) / 9
    return np.convolve(np.pad(level, 4, mode="edge"), kernel, mode="valid").astype(np.float32)
