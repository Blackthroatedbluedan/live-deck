"""Floor layouts. Every interior keeps x = -3..3, y = 0..5 low so a chart can float there."""

import math
import random

import numpy as np

import props
from kit import GLOW, SOLID, join

HALF_W, DEPTH, CORE_X, CORE_Y = 10.0, 14.0, 5.5, 10.5
FRAME = 3


def framed(part):
    part = part.moved()
    part.kind = np.where(part.kind == GLOW, GLOW, FRAME)
    return part


class Shell:
    """Flat surfaces that carry a tiling material and a lightmap rectangle."""

    def __init__(self):
        self.quads, self.glass = [], []

    def quad(self, material, origin, du, dv, density=1.0):
        self.quads.append({"material": material, "o": list(origin), "u": list(du), "v": list(dv), "density": density})

    def floor(self, material, x0, y0, x1, y1, z=0.0, density=1.0):
        self.quad(material, (x0, y0, z), (x1 - x0, 0, 0), (0, y1 - y0, 0), density)

    def ceiling(self, material, x0, y0, x1, y1, z, density=0.5):
        self.quad(material, (x0, y1, z), (x1 - x0, 0, 0), (0, y0 - y1, 0), density)

    def front(self, material, x0, x1, y, z0, z1, density=1.0):
        """Faces the viewer (-y)."""
        self.quad(material, (x0, y, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0), density)

    def back(self, material, x0, x1, y, z0, z1, density=0.5):
        self.quad(material, (x1, y, z0), (x0 - x1, 0, 0), (0, 0, z1 - z0), density)

    def left(self, material, x, y0, y1, z0, z1, density=1.0):
        """Faces -x."""
        self.quad(material, (x, y1, z0), (0, y0 - y1, 0), (0, 0, z1 - z0), density)

    def right(self, material, x, y0, y1, z0, z1, density=1.0):
        """Faces +x."""
        self.quad(material, (x, y0, z0), (0, y1 - y0, 0), (0, 0, z1 - z0), density)

    def wall(self, material, x0, y0, x1, y1, z0, z1):
        self.front(material, x0, x1, y0, z0, z1)
        self.back(material, x0, x1, y1, z0, z1)
        self.left(material, x0, y0, y1, z0, z1)
        self.right(material, x1, y0, y1, z0, z1)
        self.floor(material, x0, y0, x1, y1, z1, 0.5)

    def pane(self, x0, y0, x1, y1, z0, z1):
        self.glass.append([[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]])


def frame(kit, shell, clear, slab, floor, core="plaster", ceiling="soffit", beams=True):
    """Slab, core, columns, curtain-wall mullions and exposed services shared by every floor."""
    w, d, cx, cy = HALF_W, DEPTH, CORE_X, CORE_Y
    shell.floor(floor, -w, 0, w, cy)
    shell.floor(floor, -w, cy, -cx, d)
    shell.floor(floor, cx, cy, w, d)
    shell.ceiling(ceiling, -w, 0, w, cy, clear)
    shell.ceiling(ceiling, -w, cy, -cx, d, clear)
    shell.ceiling(ceiling, cx, cy, w, d, clear)
    shell.front("section", -w, w, 0, -slab, 0)
    shell.left("edge", -w, 0, d, -slab, 0, 0.5)
    shell.right("edge", w, 0, d, -slab, 0, 0.5)
    shell.back("edge", -w, w, d, -slab, 0, 0.5)
    shell.front(core, -cx, cx, cy, 0, clear)
    shell.left(core, -cx, cy, d, 0, clear)
    shell.right(core, cx, cy, d, 0, clear)
    shell.back("edge", -cx, cx, d, 0, clear)

    parts = []
    for x in (-7.3, 7.3):
        for y in (1.0, 7.2, 12.9):
            parts.append(framed(kit.cylinder(0.24, clear, "concrete", seg=20).moved(x, y, 0)))
    bars = []
    for side in (-1, 1):
        for i in range(11):
            y = 0.06 + i * (d - 0.12) / 10
            bars.append(kit.box(0.16, 0.055, clear + slab, "darksteel", z=-slab).moved(side * (w - 0.02), y, 0))
        for z in (0.03, clear * 0.72, clear - 0.04):
            bars.append(kit.box(0.1, d, 0.06, "darksteel", z=z - 0.03).moved(side * (w - 0.02), d / 2, 0))
        for i in range(4):
            bars.append(kit.box(0.055, 0.16, clear + slab, "darksteel", z=-slab).moved(side * (cx + 0.05 + i * (w - cx - 0.1) / 3), d - 0.02, 0))
        for z in (0.03, clear * 0.72, clear - 0.04):
            bars.append(kit.box(w - cx, 0.1, 0.06, "darksteel", z=z - 0.03).moved(side * (w + cx) / 2, d - 0.02, 0))
    parts.append(framed(join(*bars)))
    if beams:
        for x in (-7.3, -2.45, 2.45, 7.3):
            length = cy if abs(x) < cx else d
            parts.append(framed(props.ibeam(kit, length).moved(x, 0.0, clear - 0.36)))
        parts.append(framed(props.duct(kit, 17).moved(0, 6.9, clear - 0.72)))
        parts.append(framed(props.duct(kit, 8, 0.15).moved(-5.2, 3.5, clear - 0.6)))
    return parts


def strips(kit, clear, xs=(-8.6, -4.9, 4.9, 8.6), ys=(2.6, 6.0), length=2.9, drop=0.62, paint="glow"):
    light = framed(props.linear_light(kit, length, True, paint))
    return [light.moved(x, y, clear - drop) for x in xs for y in ys]


def tree(kit, height=2.6, budget=5200):
    """Money tree from Poly Haven, scaled to `height`, in a round pot."""
    plant = kit.model("pachira_aquatica_01", budget, wanted="_d")
    size = plant.tri[..., 2].max()
    return join(props.pot(kit, 0.34, 0.5, "white"), plant.moved(0, 0, 0.42, scale=(height - 0.42) / size))


def bush(kit, slug, height, budget, pot_paint="white", r=0.2, h=0.34, wanted="_a"):
    plant = kit.model(slug, budget, wanted=wanted)
    size = plant.tri[..., 2].max()
    return join(props.pot(kit, r, h, pot_paint), plant.moved(0, 0, h - 0.07, scale=(height - h + 0.07) / size))


def lobby(kit, shell, clear, slab):
    rng = random.Random(1)
    parts = frame(kit, shell, clear, slab, "terrazzo", core="plaster", beams=False)
    shell.wall("stone", -3.4, CORE_Y - 0.35, 3.4, CORE_Y - 0.02, 0, clear - 0.4)
    for side in (-1, 1):
        parts.append(props.slat_wall(kit, 1.9, clear - 0.02).moved(side * 4.5, CORE_Y - 0.05, 0))
    # Reception desk: timber battens under a white stone top.
    desk = [kit.box(4.6, 0.9, 0.06, "white", 0.012, 2, z=1.06), kit.box(4.3, 0.7, 1.06, "graphite"), kit.box(4.4, 0.02, 0.05, "glow", z=0.03, kind=GLOW).moved(0, -0.37, 0)]
    desk += [kit.box(0.055, 0.06, 0.98, "oak", z=0.08).moved(-2.2 + i * 0.1, -0.39, 0) for i in range(45)]
    parts.append(join(*desk).moved(0, 7.6, 0))
    for x in (-1.1, 1.1):
        parts.append(props.monitor(kit, "screen2", 0.55).moved(x, 7.75, 1.12, 180))
        parts.append(props.task_chair(kit, "leather", "leather").moved(x, 8.7, 0, 12 * x))
    parts.append(bush(kit, "calathea_orbifolia_01", 0.8, 2600, "brass", 0.15, 0.24).moved(1.9, 7.55, 1.12))
    parts.append(kit.model("ceramic_vase_01", 900).moved(-1.95, 7.55, 1.12, scale=1.2))
    # Lounge on the left.
    parts.append(props.rug(kit, 4.3, 3.4, "boucle").moved(-5.9, 3.5, 0))
    lounge = kit.model("mid_century_lounge_chair", 4200)
    parts += [lounge.moved(-7.2, 3.0, 0.014, 68), lounge.moved(-7.1, 4.5, 0.014, 108)]
    parts.append(props.sofa(kit, 2.2, "felt").moved(-5.3, 5.2, 0.014, 0))
    parts.append(kit.model("modern_coffee_table_02", 2400).moved(-5.5, 3.5, 0.014, 90))
    parts.append(kit.model("book_encyclopedia_set_01", 700).moved(-5.5, 3.3, 0.46, 20, scale=0.7))
    # Access gates on the right.
    for i in range(4):
        x = 4.4 + i * 1.15
        parts.append(kit.box(0.2, 1.5, 0.98, "steel", 0.03, 2).moved(x, 5.6, 0))
        parts.append(kit.box(0.14, 1.3, 0.02, "black", z=0.98).moved(x, 5.6, 0))
        parts.append(kit.box(0.05, 0.05, 0.012, "teal", z=1.0, kind=GLOW).moved(x, 5.0, 0))
        if i < 3:
            shell.pane(x + 0.12, 5.6, x + 0.55, 5.6, 0.2, 1.15)
            shell.pane(x + 0.6, 5.6, x + 1.03, 5.6, 0.2, 1.15)
    for x, y, h in ((-8.9, 1.2, 3.6), (8.9, 1.5, 3.9), (-8.8, 9.2, 3.4), (8.6, 9.4, 3.7), (-3.6, 9.5, 2.9), (3.6, 9.5, 2.9)):
        parts.append(tree(kit, h).moved(x, y, 0, rng.uniform(0, 360)))
    parts.append(props.sofa(kit, 2.0, "leather", 2, "black").moved(7.3, 2.6, 0, 96))
    parts.append(kit.model("coffee_table_round_01", 1200).moved(5.7, 2.5, 0))
    # Floating ring chandeliers.
    for x, y, z, r in ((-1.1, 4.2, 4.9, 1.25), (0.9, 5.2, 5.35, 0.9), (-0.1, 6.3, 4.55, 0.62)):
        parts.append(props.ring_light(kit, r).moved(x, y, z))
    parts += strips(kit, clear, xs=(-7.8, 7.8), ys=(3.5, 8.5), length=3.4, drop=0.12)
    parts.append(kit.box(6.6, 0.05, 0.05, "glow", z=clear - 0.36, kind=GLOW).moved(0, CORE_Y - 0.2, 0))
    return parts


def openplan(kit, shell, clear, slab):
    rng = random.Random(2)
    parts = frame(kit, shell, clear, slab, "carpet", core="teal") + strips(kit, clear) + strips(kit, clear, xs=(0,), ys=(8.4,))
    chairs = [props.task_chair(kit, "graphite", "graphite"), props.task_chair(kit, "teal", "graphite")]
    for x, y in ((-6.5, 2.7), (6.5, 2.7), (-6.5, 6.9), (6.5, 6.9), (0, 7.7)):
        parts.append(props.bench_desk(kit, rng, 2, "white", "felt", rng.choice(chairs)).moved(x, y, 0))
    for x in (-8.2, 8.2):
        parts.append(props.bench_desk(kit, rng, 1, "oak", "felt", chairs[1]).moved(x, 11.8, 0))
    # Huddle in the middle, low enough to look over.
    parts.append(props.round_rug(kit, 2.0, "boucle").moved(0, 2.7, 0))
    parts.append(kit.model("coffee_table_round_01", 1200).moved(0, 2.7, 0.014, scale=0.95))
    ottoman = kit.model("Ottoman_01", 1300)
    for a in (20, 140, 250):
        parts.append(ottoman.moved(1.35 * math.cos(math.radians(a)), 2.7 + 1.25 * math.sin(math.radians(a)), 0.014, a))
    for x, y in ((-3.6, 4.9), (3.6, 4.9)):
        parts.append(props.planter(kit, 1.5, 0.42, 0.7, "white").moved(x, y, 0))
        fern = kit.model("fern_02", 1500, wanted="_b")
        parts += [fern.moved(x + dx, y, 0.66, dx * 200, scale=0.62 / fern.tri[..., 2].max()) for dx in (-0.45, 0.02, 0.48)]
    for x, y, h in ((-9.2, 0.9, 2.3), (9.2, 4.8, 2.3), (-9.2, 9.3, 2.3), (4.8, 9.8, 2.5), (-4.8, 9.8, 2.5)):
        parts.append(tree(kit, h, 4200).moved(x, y, 0, rng.uniform(0, 360)))
    case = props.bookcase(kit, rng, 1.9, 1.2, "oak", 0.75)
    parts += [case.moved(x, CORE_Y - 0.2, 0) for x in (-2.9, 2.9)]
    parts.append(kit.model("wall_clock", 900).moved(0, CORE_Y - 0.05, 2.6, scale=1.6))
    return parts


def boardroom(kit, shell, clear, slab):
    rng = random.Random(3)
    parts = frame(kit, shell, clear, slab, "walnutfloor", core="darkpanel") + strips(kit, clear, xs=(-8.6, 8.6), ys=(2.6, 6.0, 10.5))
    table = [(2.75 * math.copysign(abs(math.cos(a)) ** 0.42, math.cos(a)), 0.82 * math.copysign(abs(math.sin(a)) ** 0.62, math.sin(a))) for a in (k * 2 * math.pi / 56 for k in range(56))]
    parts.append(kit.slab(table, 0.05, "walnut", 0.69, 0.012).moved(0, 2.45, 0))
    for x in (-1.6, 1.6):
        parts.append(kit.box(0.5, 0.62, 0.69, "graphite", 0.02, 2).moved(x, 2.45, 0))
    parts.append(kit.box(2.6, 0.12, 0.004, "black", z=0.741).moved(0, 2.45, 0))
    chair = props.task_chair(kit, "leather", "leather", "steel")
    for i in range(4):
        x = -1.95 + i * 1.3
        parts.append(chair.moved(x, 2.45 - 1.22, 0, 180 + rng.uniform(-9, 9)))
        parts.append(chair.moved(x, 2.45 + 1.22, 0, rng.uniform(-9, 9)))
        for side in (-1, 1):
            parts.append(props.papers(kit, rng, 2).moved(x, 2.45 + side * 0.5, 0.741))
    parts += [chair.moved(-3.35, 2.45, 0, 90), chair.moved(3.35, 2.45, 0, -90)]
    # Glass-walled meeting booths either side, open to the cut.
    for side in (-1, 1):
        x = side * 5.4
        shell.pane(x, 0.9, x, 7.4, 0.05, clear - 0.5)
        parts.append(kit.box(0.05, 6.6, 0.06, "black", z=clear - 0.5).moved(x, 4.15, 0))
        parts.append(kit.box(0.05, 6.6, 0.05, "black").moved(x, 4.15, 0))
        for y in (0.88, 3.05, 5.2, 7.42):
            parts.append(kit.box(0.05, 0.05, clear - 0.5, "black").moved(x, y, 0))
        parts.append(props.rug(kit, 3.2, 3.6, "felt").moved(side * 7.7, 3.2, 0))
        parts.append(props.round_table(kit, 0.6, 0.72, "oak").moved(side * 7.9, 3.6, 0.014))
        for a in (40, 160, 280):
            r = math.radians(a)
            parts.append(props.shell_chair(kit, "ochre" if side < 0 else "teal").moved(side * 7.9 + 0.85 * math.cos(r), 3.6 + 0.85 * math.sin(r), 0.014, a - 90))
        parts.append(tree(kit, 2.5, 4200).moved(side * 9.1, 6.3, 0, side * 70))
        parts.append(props.sofa(kit, 2.2, "boucle").moved(side * 7.6, 9.6, 0))
        parts.append(props.pendant(kit, 1.5, "brass").moved(side * 7.9, 3.6, clear))
    parts.append(kit.model("modern_wooden_cabinet", 3600).moved(0, 9.9, 0, scale=1.0))
    parts.append(props.slat_wall(kit, 10.8, clear - 0.02, "walnut", 0.15).moved(0, CORE_Y - 0.05, 0))
    leafy = kit.model("potted_plant_02", 4200)
    parts += [leafy.moved(-3.6, 9.7, 0, scale=1.4), leafy.moved(3.6, 9.7, 0, 120, scale=1.4)]
    parts += [framed(props.linear_light(kit, 4.6, False)).moved(0, y, clear - 0.1) for y in (1.6, 3.4)]
    return parts


def studio(kit, shell, clear, slab):
    rng = random.Random(4)
    parts = frame(kit, shell, clear, slab, "concretefloor", core="brickwarm") + strips(kit, clear, paint="glow")
    stool = kit.model("metal_stool_02", 1200)
    for x, y in ((-6.4, 2.6), (6.4, 2.6), (-6.4, 6.6), (6.4, 6.6)):
        parts.append(kit.box(2.7, 1.25, 0.045, "oak", 0.006, 2, z=0.87).moved(x, y, 0))
        for sx in (-1.2, 1.2):
            parts.append(kit.tube([(x + sx, y - 0.5, 0), (x + sx, y - 0.5, 0.86), (x + sx, y + 0.5, 0.86), (x + sx, y + 0.5, 0)], 0.025, "black", 8))
        parts.append(kit.box(2.3, 0.9, 0.03, "oak", z=0.2).moved(x, y, 0))
        parts.append(props.massing_model(kit, rng, 1.05, 0.7).moved(x - 0.6, y + 0.1, 0.915, rng.uniform(-8, 8)))
        parts.append(props.laptop(kit, "screen2").moved(x + 0.65, y - 0.2, 0.915, rng.uniform(-20, 20)))
        parts.append(props.papers(kit, rng, 4).moved(x + 0.95, y + 0.3, 0.915))
        for sx in (-0.75, 0.6):
            parts.append(stool.moved(x + sx, y - 1.0, 0, rng.uniform(0, 360)))
            parts.append(stool.moved(x + sx + 0.1, y + 1.05, 0, rng.uniform(0, 360)))
        parts.append(props.pendant(kit, 1.55, "terracotta" if y < 5 else "sage", 0.25).moved(x, y, clear))
    # Pin-up wall with drawings.
    for i in range(7):
        for j in range(2):
            w, h = rng.uniform(0.55, 0.95), rng.uniform(0.5, 0.75)
            parts.append(kit.card(w, h, rng.choice(["screen2", "paper", "screen3", "paper", "blush", "mint", "ochre"]), z=1.15 + j * 1.0, y=0, kind=SOLID).moved(-4.5 + i * 1.5 + rng.uniform(-0.15, 0.15), CORE_Y - 0.03, 0))
    parts.append(kit.model("tool_cart", 3600).moved(3.5, 7.2, 0, 30))
    shelves = kit.model("steel_frame_shelves_03", 4200)
    parts += [shelves.moved(-8.2, 10.2, 0, 0), shelves.moved(8.2, 10.2, 0, 0)]
    parts.append(kit.model("wooden_display_shelves_01", 2400).moved(-3.3, 9.9, 0))
    parts.append(props.round_rug(kit, 1.9, "terracotta").moved(0, 2.5, 0))
    arm = kit.model("modern_arm_chair_01", 3600)
    parts += [arm.moved(-1.25, 2.9, 0.014, 40, scale=0.86), arm.moved(1.25, 2.9, 0.014, -40, scale=0.86)]
    parts.append(kit.model("side_table_01", 900).moved(0, 2.5, 0.014, scale=0.8))
    for x, y, h in ((-9.2, 4.6, 2.5), (9.2, 4.6, 2.4), (0.2, 9.5, 2.5)):
        parts.append(tree(kit, h, 4200).moved(x, y, 0, rng.uniform(0, 360)))
    parts.append(props.bench_desk(kit, rng, 2, "oak", "felt", props.task_chair(kit, "ochre", "graphite")).moved(0, 7.6, 0))
    return parts


def lab(kit, shell, clear, slab):
    rng = random.Random(5)
    parts = frame(kit, shell, clear, slab, "epoxy", core="plaster") + strips(kit, clear, ys=(2.4, 5.6, 8.8), paint="glowcool")
    bench = [props.lab_bench(kit, rng, 2.7) for _ in range(3)]
    scope = kit.model("industrial_microscope", 2600)
    stool = props.stool(kit, "white", 0.66)
    for n, (x, y) in enumerate(((-6.5, 3.1), (6.5, 3.1), (-6.5, 6.6), (6.5, 6.6), (0, 7.6), (-7.9, 10.6), (7.9, 10.6))):
        parts.append(bench[n % 3].moved(x, y, 0))
        high = scope.tri[..., 2].max()
        parts.append(scope.moved(x - 0.7, y - 0.12, 0.915, 200, scale=0.52 / high))
        if n % 2:
            parts.append(props.monitor(kit, "screen1", 0.5).moved(x + 0.55, y - 0.05, 0.915))
        else:
            parts.append(props.laptop(kit, "screen1").moved(x + 0.5, y - 0.15, 0.915, 12))
        for _ in range(5):
            parts.append(props.glassware(kit, rng).moved(x + rng.uniform(-0.2, 1.2), y + rng.uniform(-0.05, 0.1), 0.915))
        parts += [stool.moved(x - 0.65, y - 0.75, 0), stool.moved(x + 0.6, y - 0.8, 0)]
    # Robot cell on a low plinth in the middle.
    parts.append(kit.box(2.6, 1.5, 0.14, "lightgrey", 0.03, 2).moved(0, 2.5, 0))
    parts.append(kit.box(2.3, 1.2, 0.006, "graphite", z=0.14).moved(0, 2.5, 0))
    parts.append(props.robot_arm(kit).moved(0.75, 2.5, 0.145, 20, scale=0.55))
    parts.append(props.robot_arm(kit).moved(-0.75, 2.5, 0.145, 200, scale=0.55))
    for i in range(5):
        parts.append(kit.box(0.14, 0.14, 0.1, rng.choice(["ochre", "teal", "white"]), 0.01).moved(-0.35 + i * 0.17, 2.3 + 0.1 * (i % 2), 0.146))
    for i in range(6):
        parts.append(kit.box(1.5, 0.55, 2.2, "white", 0.01).moved(-4.2 + i * 1.68, CORE_Y - 0.3, 0))
        parts.append(kit.box(1.2, 0.02, 1.0, "carglass", z=1.05).moved(-4.2 + i * 1.68, CORE_Y - 0.585, 0))
        parts.append(kit.box(1.3, 0.02, 0.03, "glowcool", z=2.08, kind=GLOW).moved(-4.2 + i * 1.68, CORE_Y - 0.59, 0))
    for x, y, h in ((-9.2, 0.9, 2.2), (9.2, 0.9, 2.2), (4.3, 5.2, 2.0), (-4.3, 5.2, 2.0)):
        parts.append(tree(kit, h, 4200).moved(x, y, 0, rng.uniform(0, 360)))
    return parts


def lounge(kit, shell, clear, slab):
    rng = random.Random(6)
    parts = frame(kit, shell, clear, slab, "oakfloor", core="plaster") + strips(kit, clear, xs=(-8.6, 8.6), ys=(2.6,))
    # Green wall on the core.
    parts.append(kit.box(10.6, 0.14, clear - 1.2, "forest", z=1.15).moved(0, CORE_Y - 0.1, 0))
    fern, shrub = kit.model("fern_02", 420, wanted="_b"), kit.model("shrub_04", 620)
    fh, sh = fern.tri[..., 2].max(), shrub.tri[..., 2].max()
    for i in range(17):
        for j in range(5):
            plant, high = (fern, fh) if rng.random() < 0.8 else (shrub, sh)
            parts.append(plant.moved(-5.0 + i * 0.63 + rng.uniform(-0.15, 0.15), CORE_Y - 0.14, 1.35 + j * 0.62 + rng.uniform(-0.1, 0.1), rng.uniform(-30, 30), scale=rng.uniform(0.62, 0.85) / high, tilt=58))
    # Coffee bar.
    bar = [kit.box(6.4, 0.8, 0.05, "cast", 0.008, 2, z=1.05), kit.box(6.2, 0.6, 1.05, "forest")]
    bar += [kit.box(0.09, 0.03, 0.95, "oak", z=0.05).moved(-3.0 + i * 0.136, -0.32, 0) for i in range(45)]
    parts.append(join(*bar).moved(0, 7.9, 0))
    parts.append(kit.model("CoffeeCart_01", 5200).moved(-7.9, 9.8, 0, 20, scale=1.0))
    for i in range(6):
        parts.append(props.stool(kit, "walnut", 0.74).moved(-2.5 + i, 7.15, 0))
        parts.append(props.globe(kit, 1.75 - 0.25 * (i % 2), 0.13).moved(-2.5 + i, 7.8, clear))
    for i in range(9):
        parts.append(props.mug(kit, rng.choice(["white", "teal", "terracotta"])).moved(rng.uniform(-2.8, 2.8), 7.9 + rng.uniform(-0.2, 0.2), 1.1, scale=1.1))
    for side in (-1, 1):
        parts.append(props.rug(kit, 3.9, 3.2, "boucle" if side < 0 else "felt").moved(side * 6.6, 3.0, 0))
        parts.append(props.sofa(kit, 2.3, "felt" if side < 0 else "terracotta").moved(side * 6.6, 4.2, 0.014))
        parts.append(kit.model("modern_coffee_table_01", 1600).moved(side * 6.6, 2.85, 0.014))
        parts.append(kit.model("modern_arm_chair_01", 3600).moved(side * 8.5, 2.6, 0.014, side * -75, scale=0.86))
        parts.append(tree(kit, 2.8, 4200).moved(side * 9.1, 5.2, 0, side * 40))
        for y in (7.4, 10.3):
            if side < 0 and y > 9:
                continue
            parts.append(props.round_table(kit, 0.45, 0.74, "white").moved(side * 7.6, y, 0))
            for a in (30, 150, 270):
                r = math.radians(a)
                parts.append(props.shell_chair(kit, rng.choice(["white", "sage", "ochre"])).moved(side * 7.6 + 0.72 * math.cos(r), y + 0.72 * math.sin(r), 0, a - 90))
            parts.append(props.globe(kit, 1.5, 0.17).moved(side * 7.6, y, clear))
    parts.append(props.round_rug(kit, 2.1, "ochre").moved(0, 2.6, 0))
    parts.append(kit.model("modern_coffee_table_02", 2400).moved(0, 2.6, 0.014, 90))
    ottoman = kit.model("Ottoman_01", 1300)
    parts += [ottoman.moved(x, y, 0.014, x * 50) for x, y in ((-1.4, 2.2), (1.4, 2.2), (-1.2, 3.4), (1.2, 3.4))]
    return parts


def library(kit, shell, clear, slab):
    rng = random.Random(7)
    parts = frame(kit, shell, clear, slab, "parquet", core="plaster") + strips(kit, clear, xs=(-8.6, 8.6), ys=(3.0, 8.6))
    tall = [props.bookcase(kit, rng, 1.95, 3.3, "walnut", 0.93) for _ in range(3)]
    for i in range(5):
        parts.append(tall[i % 3].moved(-4.2 + i * 2.1, CORE_Y - 0.2, 0))
        parts.append(kit.box(1.5, 0.05, 0.03, "glow", z=3.42, kind=GLOW).moved(-4.2 + i * 2.1, CORE_Y - 0.42, 0))
    low = [props.bookcase(kit, rng, 1.9, 1.5, "walnut", 0.9) for _ in range(2)]
    for side in (-1, 1):
        for k, y in enumerate((6.0, 8.4)):
            parts.append(low[k].moved(side * 5.2, y, 0))
            parts.append(low[1 - k].moved(side * 7.2, y, 0))
        parts.append(props.rug(kit, 3.6, 3.4, "felt" if side < 0 else "boucle").moved(side * 6.7, 2.7, 0))
        lounge_chair = kit.model("mid_century_lounge_chair", 4200)
        parts += [lounge_chair.moved(side * 5.8, 2.3, 0.014, side * 62), lounge_chair.moved(side * 8.3, 3.0, 0.014, side * -62)]
        parts.append(kit.model("side_table_01", 900).moved(side * 7.1, 3.5, 0.014))
        parts.append(kit.model("desk_lamp_arm_01", 1600).moved(side * 7.1, 3.5, 0.46 + 0.014, side * 40, scale=0.9))
        parts.append(tree(kit, 2.7, 4200).moved(side * 9.1, 0.9, 0, side * 110))
        parts.append(kit.box(3.0, 0.9, 0.04, "oak", 0.008, 2, z=0.72).moved(side * 7.8, 11.4, 0))
        for sx in (-1.3, 1.3):
            parts.append(kit.box(0.05, 0.8, 0.72, "black").moved(side * 7.8 + sx, 11.4, 0))
        for sx in (-0.8, 0.8):
            parts.append(props.shell_chair(kit, "forest").moved(side * 7.8 + sx, 10.7, 0, 180))
        for y in (2.6, 11.4):
            parts.append(props.pendant(kit, 1.6, "forest", 0.26).moved(side * 7.1 if y < 5 else side * 7.8, y, clear))
    parts.append(props.sofa(kit, 2.5, "leather", 3, "black").moved(0, 7.0, 0))
    parts.append(props.round_rug(kit, 2.0, "plum").moved(0, 2.6, 0))
    parts.append(kit.model("coffee_table_round_01", 1200).moved(0, 2.5, 0.014))
    parts.append(kit.model("book_encyclopedia_set_01", 700).moved(0.1, 2.5, 0.43, 15, scale=0.7))
    pillow = kit.model("throw_pillows_01", 1400)
    parts += [pillow.moved(-1.5, 2.9, 0.014, 20, scale=0.9), pillow.moved(1.5, 2.7, 0.014, 200, scale=0.9)]
    return parts


def ops(kit, shell, clear, slab):
    rng = random.Random(8)
    parts = frame(kit, shell, clear, slab, "darkcarpet", core="darkpanel", ceiling="darksoffit") + strips(kit, clear, xs=(-8.9, 8.9), ys=(2.6, 6.2, 10.2), paint="glowcool")
    chair = props.task_chair(kit, "graphite", "graphite")
    # Two arcs of consoles facing the wall display.
    for radius, count, y0 in ((6.6, 4, 7.4),):
        for side in (-1, 1):
            for i in range(count):
                a = math.radians(28 + i * 15)
                x, y = side * radius * math.sin(a) * 1.12, y0 - radius * math.cos(a) * 0.82
                turn = side * math.degrees(a) * -0.55
                desk = [kit.box(1.55, 0.75, 0.04, "graphite", 0.008, 2, z=0.72), kit.box(1.4, 0.05, 0.6, "black", z=0.1).moved(0, 0.2, 0), kit.box(1.5, 0.02, 0.02, "glowcool", z=0.68, kind=GLOW).moved(0, 0.3, 0)]
                for k in (-1, 0, 1):
                    desk.append(props.monitor(kit, f"screen{rng.choice((0, 1, 1))}", 0.47).moved(k * 0.47, 0.16 + abs(k) * -0.05, 0.76, -k * 16))
                desk.append(kit.box(0.42, 0.13, 0.014, "lightgrey", 0.004, z=0.76).moved(0, -0.2, 0))
                desk.append(chair.moved(rng.uniform(-0.1, 0.1), -0.75, 0, 180 + rng.uniform(-20, 20)))
                parts.append(join(*desk).moved(x, y, 0, turn))
    parts.append(kit.box(4.6, 1.6, 0.08, "oak", 0.02, 2).moved(0, 3.0, 0))
    parts.append(kit.box(4.4, 0.03, 0.03, "blue", z=0.03, kind=GLOW).moved(0, 2.19, 0))
    parts.append(props.round_table(kit, 0.95, 0.5, "white").moved(0, 3.0, 0.08))
    rack = [props.server_rack(kit, rng) for _ in range(3)]
    for i in range(14):
        parts.append(rack[i % 3].moved(-4.5 + i * 0.692, CORE_Y - 0.5, 0))
    parts.append(kit.box(9.9, 0.04, 0.04, "blue", z=2.25, kind=GLOW).moved(0, CORE_Y - 0.5, 0))
    for side in (-1, 1):
        parts.append(props.bench_desk(kit, rng, 2, "graphite", "navy", chair).moved(side * 7.3, 10.3, 0))
        parts.append(tree(kit, 2.5, 4200).moved(side * 9.2, 0.8, 0, side * 80))
    return parts


def roof(kit, shell, clear, slab):
    rng = random.Random(9)
    w, d, cx, cy = HALF_W, DEPTH, CORE_X, CORE_Y
    shell.floor("pavers", -w, 0, w, d)
    shell.front("section", -w, w, 0, -slab, 0)
    shell.left("edge", -w, 0, d, -slab, 0.45, 0.5)
    shell.right("edge", w, 0, d, -slab, 0.45, 0.5)
    shell.back("edge", -w, w, d, -slab, 0.45, 0.5)
    for x in (-w, w - 0.25):
        shell.front("section", x, x + 0.25, 0, 0, 0.45)
        shell.floor("edge", x, 0, x + 0.25, d, 0.45, 0.6)
    shell.right("edge", -w + 0.25, 0, d, 0, 0.45, 0.6)
    shell.left("edge", w - 0.25, 0, d, 0, 0.45, 0.6)
    shell.floor("edge", -w, d - 0.25, w, d, 0.45, 0.6)
    shell.front("edge", -w + 0.25, w - 0.25, d - 0.25, 0, 0.45, 0.6)
    # Lift house.
    shell.wall("darkpanel", -cx, cy, cx, d - 0.6, 0, 3.3)
    shell.wall("deck", -6.9, 1.0, 6.9, 8.9, 0, 0.12)
    parts = [framed(props.slat_wall(kit, 2 * cx, 3.24, "oak", 0.15).moved(0, cy - 0.05, 0.02))]
    for side in (-1, 1):
        for i in range(8):
            y = 0.3 + i * (d - 0.6) / 7
            parts.append(framed(kit.box(0.05, 0.05, 1.05, "steel", z=0.45).moved(side * (w - 0.12), y, 0)))
        shell.pane(side * (w - 0.12), 0.3, side * (w - 0.12), d - 0.3, 0.52, 1.45)
        parts.append(framed(kit.box(0.06, d - 0.5, 0.04, "steel", z=1.48).moved(side * (w - 0.12), d / 2, 0)))
    shell.pane(-w + 0.12, d - 0.12, w - 0.12, d - 0.12, 0.52, 1.45)
    parts.append(framed(kit.box(2 * w - 0.2, 0.06, 0.04, "steel", z=1.48).moved(0, d - 0.12, 0)))
    # Timber pergola over the lounge.
    for x in (-3.9, 3.9):
        for y in (4.1, 8.3):
            parts.append(framed(kit.box(0.15, 0.15, 3.0, "graphite", z=0.12).moved(x, y, 0)))
    for y in (4.1, 8.3):
        parts.append(framed(kit.box(8.5, 0.14, 0.2, "graphite", z=3.1).moved(0, y, 0)))
    for i in range(20):
        parts.append(framed(kit.box(0.07, 5.0, 0.16, "oak", z=3.3).moved(-4.1 + i * 0.4316, 6.2, 0)))
    for k in range(3):
        y = 4.3 + k * 1.9
        line = [(-3.9 + i * 0.52, y, 3.02 - 0.34 * math.sin(math.pi * (i % 7.5) / 7.5)) for i in range(16)]
        parts.append(kit.tube(line, 0.006, "black", 4))
        parts += [kit.lathe([(0, 0), (0.035, -0.03), (0.04, -0.06), (0.022, -0.09), (0, -0.1)], "glow", 8, GLOW).moved(*p) for p in line[1::2]]
    parts.append(props.sofa(kit, 2.5, "felt").moved(0, 7.6, 0.12))
    parts += [props.sofa(kit, 2.0, "boucle", 2).moved(side * 2.6, 6.2, 0.12, side * -90) for side in (-1, 1)]
    parts.append(props.rug(kit, 4.6, 3.4, "boucle").moved(0, 6.2, 0.12))
    parts.append(kit.model("modern_coffee_table_02", 2400).moved(0, 6.1, 0.134, 90))
    chairs = kit.model("outdoor_table_chair_set_01", 5600)
    parts += [chairs.moved(-5.4, 3.0, 0.12, 15), chairs.moved(5.4, 3.0, 0.12, -40)]
    # Raised beds and trees.
    shrub, fern = kit.model("shrub_04", 1500), kit.model("fern_02", 640, wanted="_b")
    sh, fh = shrub.tri[..., 2].max(), fern.tri[..., 2].max()
    for x, y, bw, bd in ((-8.5, 3.2, 1.3, 4.6), (8.5, 3.2, 1.3, 4.6), (-8.5, 9.2, 1.3, 5.2), (8.5, 9.2, 1.3, 5.2), (0, 9.75, 9.6, 0.9)):
        parts.append(props.planter(kit, bw, bd, 0.66, "cast").moved(x, y, 0))
        for _ in range(round(bw * bd * 2.2)):
            plant, high = (shrub, sh) if rng.random() < 0.16 else (fern, fh)
            parts.append(plant.moved(x + rng.uniform(-0.38, 0.38) * bw, y + rng.uniform(-0.45, 0.45) * bd, 0.6, rng.uniform(0, 360), scale=rng.uniform(0.6, 1.05) / high))
    tall = kit.model("pachira_aquatica_01", 3800, wanted="_d")
    th = tall.tri[..., 2].max()
    for x, y, h in ((-8.5, 2.2, 2.9), (8.5, 2.0, 3.1), (-8.5, 7.9, 3.4), (8.5, 8.3, 3.2), (-8.4, 11.0, 2.9), (8.4, 11.2, 3.0)):
        parts.append(tall.moved(x, y, 0.6, rng.uniform(0, 360), scale=h / th))
    return parts


ROOMS = {
    "lobby": (lobby, 6.5), "openplan": (openplan, 4.5), "boardroom": (boardroom, 4.5), "studio": (studio, 4.5),
    "lab": (lab, 4.5), "lounge": (lounge, 4.5), "library": (library, 4.5), "ops": (ops, 4.5), "roof": (roof, 4.5),
}
