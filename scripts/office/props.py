"""Parametric office furniture. Seats face -y (the cut side); monitors show their picture to -y."""

import math

import bmesh
import numpy as np

from kit import GLOW, Kit, join


def curved_panel(kit: Kit, w, h, paint, curve, lean, thick=0.03, cells=6):
    bm = bmesh.new()
    rows = []
    for j in range(cells + 1):
        v = j / cells
        row = []
        for i in range(cells + 1):
            u = i / cells * 2 - 1
            # Rounded-rectangle outline: pull the sides in near the top and bottom.
            pinch = 1 - 0.28 * abs(v * 2 - 1) ** 5
            row.append(bm.verts.new((u * w / 2 * pinch, -curve * u * u + lean * v + 0.035 * math.sin(v * math.pi), v * h)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(cells):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thick)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return kit.from_bmesh(bm, paint, 60)


def task_chair(kit, seat="graphite", back="graphite", frame="black", arms=True):
    parts = [
        kit.cushion(0.5, 0.48, 0.09, seat, z=0.43),
        curved_panel(kit, 0.47, 0.58, back, 0.07, 0.11).moved(0, 0.19, 0.57),
        kit.tube([(0, 0.1, 0.42), (0, 0.27, 0.44), (0, 0.29, 0.62), (0, 0.27, 0.85)], 0.018, frame, 6),
        kit.cylinder(0.028, 0.3, "steel", z=0.13, seg=10),
        kit.box(0.26, 0.24, 0.03, frame, z=0.4),
    ]
    for k in range(5):
        a = k * 2 * math.pi / 5 + 0.3
        c, s = math.cos(a), math.sin(a)
        parts.append(kit.tube([(0, 0, 0.14), (c * 0.16, s * 0.16, 0.115), (c * 0.31, s * 0.31, 0.075)], 0.018, frame, 6))
        parts.append(kit.cylinder(0.03, 0.045, "rubber", seg=8).moved(c * 0.31, s * 0.31, 0))
    if arms:
        for side in (-1, 1):
            parts.append(kit.tube([(side * 0.22, 0.02, 0.42), (side * 0.3, 0.02, 0.45), (side * 0.3, 0.02, 0.64)], 0.014, frame, 6))
            parts.append(kit.box(0.07, 0.26, 0.025, frame, 0.01, 1, z=0.64).moved(side * 0.3, 0, 0))
    return join(*parts)


def shell_chair(kit, paint="white", leg="oak"):
    parts = [kit.cushion(0.46, 0.44, 0.05, paint, z=0.43, puff=0.45), curved_panel(kit, 0.46, 0.38, paint, 0.1, 0.1, 0.02, 6).moved(0, 0.17, 0.46)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(kit.tube([(sx * 0.13, sy * 0.12, 0.43), (sx * 0.22, sy * 0.21, 0)], 0.014, leg, 6))
    return join(*parts)


def stool(kit, paint="oak", h=0.66):
    parts = [kit.cylinder(0.17, 0.04, paint, z=h, seg=18, bevel=0.01)]
    ring = [(0.17 * math.cos(a), 0.17 * math.sin(a), h * 0.35) for a in (k * math.pi / 6 for k in range(12))]
    parts.append(kit.tube(ring, 0.008, "black", 5, closed=True))
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        parts.append(kit.tube([(0.1 * math.cos(a), 0.1 * math.sin(a), h), (0.2 * math.cos(a), 0.2 * math.sin(a), 0)], 0.011, "black", 6))
    return join(*parts)


def monitor(kit, screen, w=0.62, frame="black"):
    h = w * 0.5625
    return join(
        kit.box(w + 0.016, 0.022, h + 0.016, frame, 0.005, z=0.13),
        kit.card(w, h, screen, z=0.138, y=-0.0125),
        kit.box(0.05, 0.03, 0.26, "darksteel", z=0.005).moved(0, 0.03, 0),
        kit.box(0.24, 0.17, 0.008, "darksteel", 0.003).moved(0, 0.02, 0),
    )


def laptop(kit, screen):
    return join(
        kit.box(0.32, 0.22, 0.014, "aluminium", 0.004),
        kit.box(0.28, 0.1, 0.002, "black", z=0.014).moved(0, 0.03, 0),
        join(kit.box(0.32, 0.008, 0.21, "aluminium", 0.003), kit.card(0.3, 0.185, screen, z=0.014, y=-0.0055)).moved(0, 0.11, 0.012, tilt=-16),
    )


def mug(kit, paint):
    return kit.lathe([(0, 0), (0.036, 0), (0.04, 0.09), (0.034, 0.09), (0.031, 0.012), (0, 0.012)], paint, 12)


def papers(kit, rng, n=3):
    return join(*(kit.box(0.21, 0.297, 0.003, "paper", z=i * 0.003).moved(rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03), 0, rng.uniform(-14, 14)) for i in range(n)))


def books(kit, rng, width, h=0.26, depth=0.2):
    """A run of upright books."""
    paints = ["navy", "slateblue", "sage", "terracotta", "ochre", "cream", "offwhite", "rust", "forest", "slate", "plum", "blush"]
    parts, x = [], 0.0
    while x < width - 0.03:
        t = rng.uniform(0.018, 0.05)
        if rng.random() < 0.07:
            x += rng.uniform(0.08, 0.22)
            continue
        tall = h * rng.uniform(0.68, 1)
        parts.append(kit.box(t * 0.94, depth * rng.uniform(0.75, 1), tall, rng.choice(paints)).moved(x + t / 2, rng.uniform(-0.01, 0.01), 0))
        x += t
    return join(*parts) if parts else None


def book_stack(kit, rng, count=4):
    """A few books lying on a table."""
    parts, z = [], 0.0
    for paint in rng.sample(["cream", "navy", "terracotta", "ochre", "slate"], count):
        h = rng.uniform(0.022, 0.04)
        parts.append(kit.box(rng.uniform(0.2, 0.25), rng.uniform(0.15, 0.18), h, paint, z=z).moved(turn=rng.uniform(-14, 14)))
        z += h
    return join(*parts)


def bench_desk(kit, rng, seats=2, top="white", screen_paint="felt", chair=None):
    """Two-sided bench: `seats` places on each long side."""
    w = 1.5 * seats
    chair = chair or task_chair(kit)
    parts = [
        kit.box(w, 0.74, 0.028, top, 0.006, 2, z=0.72).moved(0, -0.39, 0),
        kit.box(w, 0.74, 0.028, top, 0.006, 2, z=0.72).moved(0, 0.39, 0),
        kit.box(w - 0.1, 0.03, 0.42, screen_paint, 0.012, 2, z=0.7),
        kit.box(w - 0.3, 0.22, 0.05, "graphite", z=0.56),
    ]
    for x in (-w / 2 + 0.12, w / 2 - 0.12, 0):
        parts.append(kit.tube([(x, -0.68, 0), (x, -0.62, 0.71), (x, 0.62, 0.71), (x, 0.68, 0)], 0.022, "white", 8))
    for i in range(seats):
        for side in (-1, 1):
            x = (i - (seats - 1) / 2) * 1.5
            turn = 0 if side < 0 else 180
            place = [monitor(kit, f"screen{rng.randrange(4)}", 0.64).moved(-0.02 + rng.uniform(-0.05, 0.05), 0.24, 0)]
            if rng.random() < 0.45:
                place.append(laptop(kit, f"screen{rng.randrange(4)}").moved(0.5, 0.02, 0, -18))
            place += [
                kit.box(0.42, 0.13, 0.014, "lightgrey", 0.004).moved(0, -0.12, 0),
                kit.box(0.06, 0.1, 0.022, "white", 0.01, 2).moved(0.32, -0.12, 0),
                mug(kit, rng.choice(["white", "slate", "ochre", "terracotta"])).moved(-0.46, rng.uniform(-0.1, 0.1), 0),
            ]
            if rng.random() < 0.7:
                place.append(papers(kit, rng).moved(-0.52, -0.16, 0, rng.uniform(-10, 10)))
            parts.append(join(*place).moved(x if side < 0 else -x, side * 0.38, 0.748, turn))
            parts.append(chair.moved(x + rng.uniform(-0.12, 0.12), side * rng.uniform(0.98, 1.15), 0, turn + 180 + rng.uniform(-28, 28)))
    return join(*parts)


def sofa(kit, w=2.1, paint="boucle", seats=3, leg="oak"):
    d = 0.88
    parts = [kit.cushion(w, d, 0.2, paint, z=0.14, puff=0.3), kit.cushion(w, 0.2, 0.5, paint, z=0.3, puff=0.45).moved(0, d / 2 - 0.1, 0)]
    inner = w - 0.36
    for i in range(seats):
        x = (i - (seats - 1) / 2) * inner / seats
        parts.append(kit.cushion(inner / seats - 0.01, d - 0.22, 0.16, paint, z=0.31, puff=0.4).moved(x, -0.06, 0))
        parts.append(kit.cushion(inner / seats - 0.03, 0.17, 0.4, paint, puff=0.48).moved(x, d / 2 - 0.25, 0.44, tilt=-10))
    for side in (-1, 1):
        parts.append(kit.cushion(0.18, d, 0.42, paint, z=0.16, puff=0.45).moved(side * (w / 2 - 0.09), 0, 0))
        for y in (-0.34, 0.34):
            parts.append(kit.cylinder(0.02, 0.15, leg, seg=8).moved(side * (w / 2 - 0.12), y, 0))
    return join(*parts)


def rug(kit, w, d, paint):
    return kit.box(w, d, 0.014, paint, 0.005)


def round_rug(kit, r, paint):
    return kit.cylinder(r, 0.014, paint, seg=40)


def round_table(kit, r, h, top="white", leg="black"):
    return join(
        kit.cylinder(r, 0.03, top, z=h - 0.03, seg=32, bevel=0.008),
        kit.cylinder(0.035, h - 0.04, leg, seg=12),
        kit.lathe([(0, 0), (r * 0.62, 0), (r * 0.6, 0.014), (0.05, 0.03), (0, 0.03)], leg, 24),
    )


def drum_table(kit, r, h, top="oak", base="walnut"):
    """Low table on one solid drum, with no thin legs."""
    return join(
        kit.cylinder(r, 0.05, top, z=h - 0.05, seg=40, bevel=0.012),
        kit.cylinder(r * 0.66, h - 0.05, base, seg=40, top=r * 0.72),
    )


def pendant(kit, drop, paint="black", r=0.19):
    """Dome lamp hanging `drop` below z = 0."""
    return join(
        kit.cylinder(0.006, drop, "black", z=-drop, seg=5),
        kit.lathe([(0.02, 0.0), (0.05, -0.02), (r * 0.7, -0.09), (r, -0.19), (r * 0.97, -0.19), (r * 0.66, -0.095), (0.02, -0.03)], paint, 22).moved(0, 0, -drop),
        kit.lathe([(0, -0.1), (0.05, -0.12), (0.06, -0.15), (0.04, -0.185), (0, -0.19)], "glow", 12, GLOW).moved(0, 0, -drop),
    )


def globe(kit, drop, r=0.16):
    ball = [(r * math.sin(a), r * math.cos(a) - r) for a in (k * math.pi / 9 for k in range(10))]
    return join(
        kit.cylinder(0.006, drop, "black", z=-drop, seg=5),
        kit.cylinder(0.03, 0.05, "brass", z=-drop - 0.01, seg=12),
        kit.lathe(ball, "glow", 18, GLOW).moved(0, 0, -drop),
    )


def ring_light(kit, r, drop, tube=0.045):
    """Ring lamp hung level from the ceiling, `drop` above it, on three plumb cables."""
    ring = [(r * math.cos(a), r * math.sin(a), 0) for a in (k * 2 * math.pi / 48 for k in range(48))]
    outer = [(p[0] * 1.035, p[1] * 1.035, 0.035) for p in ring]
    hang = [(r * math.cos(a), r * math.sin(a)) for a in (k * 2 * math.pi / 3 + 0.5 for k in range(3))]
    cables = [kit.cylinder(0.006, drop, "darksteel", seg=5).moved(x, y, 0) for x, y in hang]
    cables += [kit.cylinder(0.045, 0.03, "brass", z=drop - 0.03, seg=12).moved(x, y, 0) for x, y in hang]
    return join(kit.tube(ring, tube, "glow", 8, closed=True, kind=GLOW), kit.tube(outer, tube, "brass", 8, closed=True), *cables)


def linear_light(kit, length, along_y=True, paint="glow"):
    size = (0.09, length) if along_y else (length, 0.09)
    return join(
        kit.box(size[0], size[1], 0.07, "white", z=0),
        kit.box(size[0] - 0.02, size[1] - 0.02, 0.012, paint, z=-0.012, kind=GLOW),
        kit.cylinder(0.005, 0.4, "black", z=0.07, seg=4).moved(0 if along_y else length / 2 - 0.3, length / 2 - 0.3 if along_y else 0, 0),
        kit.cylinder(0.005, 0.4, "black", z=0.07, seg=4).moved(0 if along_y else 0.3 - length / 2, 0.3 - length / 2 if along_y else 0, 0),
    )


def ibeam(kit, length, h=0.36, w=0.2, paint="beam"):
    """Steel beam along y with its section at y = 0."""
    parts = [kit.box(w, length, 0.022, paint, z=0), kit.box(w, length, 0.022, paint, z=h - 0.022), kit.box(0.016, length, h - 0.05, paint, z=0.025)]
    return join(*(p.moved(0, length / 2, 0) for p in parts))


def duct(kit, length, r=0.24):
    """Round air duct along x with seams and two outlets."""
    parts = [kit.cylinder(r, length, "duct", z=-length / 2, seg=24)]
    for k in range(int(length / 1.1) + 1):
        parts.append(kit.cylinder(r + 0.014, 0.035, "duct", z=-length / 2 + k * 1.1, seg=24))
    body = join(*parts)
    turned = body.moved()
    turned.tri = body.tri[..., [2, 1, 0]] * np.array([1, 1, -1])
    turned.normal = body.normal[..., [2, 1, 0]] * np.array([1, 1, -1])
    vents = [kit.box(0.34, 0.22, 0.12, "duct", z=-r - 0.1).moved(x, 0, 0) for x in np.arange(-length / 2 + 1.5, length / 2 - 1, 2.6)]
    return join(turned, *vents)


def bookcase(kit, rng, w=1.9, h=2.6, paint="walnut", filled=0.9):
    parts = [kit.box(w, 0.02, h, paint).moved(0, 0.15, 0)]
    for x in (-w / 2 + 0.015, 0, w / 2 - 0.015):
        parts.append(kit.box(0.03, 0.32, h, paint).moved(x, 0, 0))
    rows = round(h / 0.37)
    for r in range(rows + 1):
        z = r * (h - 0.03) / rows
        parts.append(kit.box(w, 0.32, 0.03, paint, z=z))
        if r == rows:
            continue
        for cell in (-1, 1):
            if rng.random() > filled:
                parts.append(mug(kit, rng.choice(["white", "brass", "terracotta"])).moved(cell * w / 4, 0, z + 0.03, scale=1.9))
                continue
            run = books(kit, rng, w / 2 - 0.08, h / rows * 0.82)
            if run:
                parts.append(run.moved(-w / 2 + 0.04 if cell < 0 else 0.03, 0, z + 0.03))
    return join(*parts)


def lab_bench(kit, rng, w=2.4, slug_scope=None):
    parts = [
        kit.box(w, 0.8, 0.035, "graphite", 0.006, 2, z=0.88),
        kit.box(w - 0.1, 0.66, 0.1, "white", z=0),
    ]
    for i in range(4):
        x = (i - 1.5) * (w - 0.12) / 4
        parts.append(kit.box((w - 0.12) / 4 - 0.012, 0.68, 0.76, "white", 0.006, z=0.11).moved(x, 0, 0))
        parts.append(kit.box(0.16, 0.02, 0.014, "steel", z=0.78).moved(x, -0.35, 0))
    for x in (-w / 2 + 0.06, w / 2 - 0.06):
        parts.append(kit.box(0.04, 0.04, 0.95, "aluminium", z=0.915).moved(x, 0.28, 0))
    for z in (1.34, 1.74):
        parts.append(kit.box(w, 0.28, 0.02, "aluminium", z=z).moved(0, 0.28, 0))
        x = -w / 2 + 0.16
        while x < w / 2 - 0.12:
            parts.append(glassware(kit, rng).moved(x, 0.27, z + 0.02))
            x += rng.uniform(0.13, 0.3)
    return join(*parts)


def glassware(kit, rng):
    paint = rng.choice(["blue", "sand", "ochre", "white", "mint", "terracotta", "lightgrey", "white"])
    shape = rng.randrange(3)
    if shape == 0:
        return join(kit.cylinder(0.05, 0.16, paint, seg=12, bevel=0.008), kit.cylinder(0.028, 0.05, "white", z=0.16, seg=10))
    if shape == 1:
        return kit.lathe([(0, 0), (0.07, 0), (0.072, 0.02), (0.022, 0.13), (0.022, 0.19), (0.028, 0.195), (0, 0.195)], paint, 14)
    return kit.box(0.16, 0.18, 0.13, paint, 0.008)


def robot_arm(kit):
    """Six-axis bench robot."""
    return join(
        kit.cylinder(0.13, 0.1, "darksteel", seg=20, bevel=0.01), kit.cylinder(0.095, 0.16, "paintwhite", z=0.1, seg=20, bevel=0.02),
        kit.tube([(0, 0, 0.24), (0.06, 0, 0.6), (0.1, 0, 0.72)], 0.06, "paintwhite", 14),
        kit.cylinder(0.085, 0.2, "ochre", z=-0.1, seg=18, bevel=0.02).moved(0.1, 0.0, 0.74, tilt=90),
        kit.tube([(0.1, 0, 0.74), (-0.2, 0, 0.86), (-0.42, 0, 0.82)], 0.045, "paintwhite", 14),
        kit.cylinder(0.06, 0.15, "ochre", z=-0.075, seg=16, bevel=0.015).moved(-0.43, 0, 0.82, tilt=90),
        kit.tube([(-0.43, 0, 0.82), (-0.47, 0, 0.62)], 0.032, "steel", 12),
        kit.box(0.1, 0.03, 0.05, "graphite").moved(-0.47, 0, 0.57),
    )


def server_rack(kit, rng):
    parts = [kit.box(0.64, 0.9, 2.1, "black", 0.01)]
    for i in range(19):
        z = 0.1 + i * 0.103
        parts.append(kit.box(0.54, 0.02, 0.09, "graphite", z=z).moved(0, -0.455, 0))
        for k in range(4):
            if rng.random() < 0.75:
                card = kit.card(0.012, 0.012, rng.choice(["glowcool", "glow", "ochre"]), z=z + 0.04, y=-0.467)
                parts.append(card.moved(-0.2 + k * 0.035, 0, 0))
    return join(*parts)


def massing_model(kit, rng, w=0.9, d=0.6):
    """Architect's white city model on a timber base."""
    parts = [kit.box(w, d, 0.03, "oak", 0.004)]
    nx, ny = round(w / 0.14), round(d / 0.14)
    for i in range(nx):
        for j in range(ny):
            if rng.random() < 0.16:
                continue
            centre = 1 - abs(i - nx / 2) / nx - abs(j - ny / 2) / ny
            h = rng.uniform(0.04, 0.1) + max(0, centre - 0.4) * rng.uniform(0.1, 0.42)
            paint = "terracotta" if rng.random() < 0.06 else "white"
            parts.append(kit.box(rng.uniform(0.07, 0.1), rng.uniform(0.07, 0.1), h, paint).moved((i + 0.5) / nx * (w - 0.08) - w / 2 + 0.04, (j + 0.5) / ny * (d - 0.08) - d / 2 + 0.04, 0.03))
    return join(*parts)


def planter(kit, w, d, h, paint="graphite"):
    return join(
        kit.box(w, d, h - 0.03, paint, 0.008),
        kit.box(w, 0.03, 0.04, paint, z=h - 0.04).moved(0, d / 2 - 0.015, 0), kit.box(w, 0.03, 0.04, paint, z=h - 0.04).moved(0, 0.015 - d / 2, 0),
        kit.box(0.03, d, 0.04, paint, z=h - 0.04).moved(w / 2 - 0.015, 0, 0), kit.box(0.03, d, 0.04, paint, z=h - 0.04).moved(0.015 - w / 2, 0, 0),
        kit.box(w - 0.06, d - 0.06, 0.012, "soil", z=h - 0.03),
    )


def pot(kit, r, h, paint="white"):
    return join(
        kit.lathe([(0, 0), (r * 0.78, 0), (r * 0.82, 0.01), (r, h), (r * 0.93, h), (r * 0.9, h - 0.05), (0, h - 0.05)], paint, 24),
        kit.cylinder(r * 0.89, 0.01, "soil", z=h - 0.055, seg=18),
    )


def slat_wall(kit, w, h, paint="walnut", pitch=0.11):
    """Timber battens standing in front of a wall."""
    return join(*(kit.box(0.045, 0.05, h, paint).moved(-w / 2 + pitch * (i + 0.5), 0, 0) for i in range(int(w / pitch))))
