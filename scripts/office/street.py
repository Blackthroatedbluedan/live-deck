"""Blender: street furniture and vehicles around the tower, with ambient occlusion baked per vertex.

blender -b --factory-startup -P street.py -- <work dir>
"""

import math
import pathlib
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import kit as mesh_kit  # noqa: E402
from kit import Kit, join  # noqa: E402
from rooms import average_corners, diffuse_material, mesh_object  # noqa: E402


def loft(kit, sections, paint, points=20, power=5.0, smooth=50):
    """Skin over rounded-rectangle sections along x: (x, half width low, half width high, z low, z high)."""
    bm = bmesh.new()
    rings = []
    for x, low, high, z0, z1 in sections:
        ring = []
        for k in range(points):
            a = 2 * math.pi * (k + 0.5) / points
            c, s = math.cos(a), math.sin(a)
            r = (abs(c) ** power + abs(s) ** power) ** (-1 / power)
            t = (r * s + 1) / 2
            ring.append(bm.verts.new((x, r * c * (low + (high - low) * t), z0 + (z1 - z0) * t)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(points):
            bm.faces.new((a[k], a[(k + 1) % points], b[(k + 1) % points], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return kit.from_bmesh(bm, paint, smooth)


def wheel(kit, r, w):
    tyre = kit.cylinder(r, w, "rubber", seg=16, bevel=0.03)
    hub = kit.cylinder(r * 0.66, w + 0.02, "aluminium", z=-0.01, seg=12)
    return join(tyre, hub).moved(y=w / 2, z=r, tilt=90)


def wheels(kit, xs, half, r, w):
    out = []
    for x in xs:
        for side in (-1, 1):
            out.append(wheel(kit, r, w).moved(x=x, y=side * (half - w / 2)))
            out.append(kit.cylinder(r * 1.2, 0.03, "black", seg=14).moved(x=x, y=side * (half - 0.035) + 0.015, z=r * 1.04, tilt=90))
    return out


def car(kit, tall=0.0):
    """Front at +x. The body is white so that instances can tint it."""
    h = tall
    body = loft(kit, [
        (-2.26, 0.74, 0.7, 0.42, 0.86 + h), (-2.16, 0.86, 0.8, 0.3, 0.97 + h), (-1.7, 0.91, 0.85, 0.24, 1.0 + h), (-0.9, 0.92, 0.86, 0.22, 0.99 + h),
        (0.6, 0.92, 0.85, 0.22, 0.96 + h), (1.3, 0.91, 0.82, 0.23, 0.9 + h), (1.9, 0.87, 0.76, 0.27, 0.8 + h), (2.18, 0.76, 0.68, 0.33, 0.7 + h), (2.27, 0.62, 0.58, 0.4, 0.62 + h),
    ], "paintwhite", points=18)
    tail = -2.02 if tall else -1.72
    cabin = loft(kit, [
        (tail, 0.78, 0.72, 0.9 + h, 1.0 + h), (tail + 0.42, 0.82, 0.66, 0.9 + h, 1.36 + h * 1.25), (-0.5, 0.83, 0.65, 0.9 + h, 1.45 + h * 1.25),
        (0.25, 0.82, 0.65, 0.9 + h, 1.41 + h * 1.25), (1.12, 0.78, 0.7, 0.86 + h, 0.95 + h),
    ], "carglass", points=16)
    roof = loft(kit, [
        (tail + 0.5, 0.6, 0.56, 1.33 + h * 1.25, 1.39 + h * 1.25), (-0.5, 0.655, 0.6, 1.38 + h * 1.25, 1.475 + h * 1.25), (0.2, 0.63, 0.58, 1.36 + h * 1.25, 1.43 + h * 1.25),
    ], "paintwhite", points=16)
    parts = [body, cabin, roof, *wheels(kit, (-1.38, 1.38), 0.95, 0.33 + h * 0.3, 0.22)]
    for side in (-1, 1):
        parts.append(kit.box(0.16, 0.36, 0.11, "glowcool", 0.03).moved(x=2.14, y=side * 0.53, z=0.6 + h, turn=side * 24))
        parts.append(kit.box(0.1, 0.34, 0.1, "red", 0.02).moved(x=-2.2, y=side * 0.58, z=0.76 + h, turn=-side * 12))
        parts.append(kit.box(0.14, 0.2, 0.12, "paintwhite", 0.03).moved(x=0.72, y=side * 0.98, z=0.96 + h))
        parts.append(kit.box(0.05, 0.03, 0.44, "paintwhite").moved(x=-0.42, y=side * 0.755, z=0.95 + h, tilt=side * 20))
    return join(*parts)


def bus(kit):
    shell = loft(kit, [(-5.7, 1.16, 1.1, 0.45, 2.95), (-5.6, 1.24, 1.2, 0.34, 3.08), (5.5, 1.24, 1.2, 0.34, 3.08), (5.72, 1.16, 1.08, 0.42, 2.94)], "paintwhite", points=28, power=9)
    band = loft(kit, [(-5.3, 1.255, 1.225, 1.3, 2.62), (5.3, 1.255, 1.225, 1.3, 2.62)], "carglass", points=28, power=14)
    front = loft(kit, [(5.5, 1.12, 1.06, 1.05, 2.7), (5.76, 1.06, 1.0, 1.1, 2.66)], "carglass", points=20, power=10)
    parts = [shell, band, front, *wheels(kit, (-3.3, 3.6), 1.25, 0.5, 0.3)]
    for i in range(7):
        parts.append(kit.box(0.09, 2.53, 1.3, "black").moved(x=-4.5 + i * 1.5, z=1.31))
    parts.append(kit.box(3.2, 1.5, 0.28, "aluminium", 0.08).moved(x=-2.4, z=3.04))
    parts.append(kit.box(1.8, 1.4, 0.2, "aluminium", 0.06).moved(x=2.2, z=3.04))
    for side in (-1, 1):
        parts.append(kit.box(0.1, 0.36, 0.16, "glowcool", 0.03).moved(x=5.72, y=side * 0.82, z=0.66))
        parts.append(kit.box(0.08, 0.2, 0.4, "red", 0.03).moved(x=-5.7, y=side * 0.95, z=0.9))
    return join(*parts)


def lamp(kit):
    pole = kit.tube([(0, 0, 0), (0, 0, 6.6), (0, -0.12, 7.0), (0, -0.5, 7.25), (0, -1.7, 7.35)], 0.06, "graphite", seg=8)
    return join(
        kit.cylinder(0.13, 0.9, "graphite", seg=12, top=0.08), pole,
        kit.box(0.26, 0.9, 0.07, "graphite", 0.02).moved(y=-1.75, z=7.33), kit.box(0.18, 0.7, 0.02, "glow").moved(y=-1.78, z=7.31),
    )


def bench(kit):
    slats = [kit.box(2.2, 0.085, 0.045, "oak", 0.01).moved(y=-0.22 + i * 0.11, z=0.43) for i in range(5)]
    back = [kit.box(2.2, 0.04, 0.085, "oak", 0.01).moved(y=0.27 + i * 0.03, z=0.56 + i * 0.12) for i in range(3)]
    legs = [join(kit.box(0.06, 0.5, 0.05, "graphite").moved(x=x, z=0.38), kit.box(0.06, 0.06, 0.4, "graphite").moved(x=x, y=-0.2), kit.box(0.06, 0.06, 0.85, "graphite").moved(x=x, y=0.27)) for x in (-0.85, 0.85)]
    return join(*slats, *back, *legs)


def figure(kit, stride):
    """Plain scale-model person, about 1.74 m tall, facing +x."""
    def limb(points, r0, r1):
        return loft_round(kit, points, r0, r1)
    parts = [
        kit.lathe([(0, 1.5), (0.06, 1.49), (0.085, 1.56), (0.098, 1.63), (0.085, 1.7), (0.05, 1.74), (0, 1.75)], "figure", seg=12).moved(x=0.01, scale=(1.08, 0.86, 1)),
        kit.lathe([(0.0, 0.8), (0.14, 0.82), (0.17, 0.92), (0.15, 1.1), (0.185, 1.32), (0.17, 1.42), (0.06, 1.47), (0.05, 1.52), (0, 1.53)], "figure", seg=12).moved(scale=(0.68, 1.12, 1)),
    ]
    for side in (-1, 1):
        reach = stride * side
        parts.append(limb([(0, side * 0.085, 0.86), (reach * 0.5 + 0.03, side * 0.085, 0.46), (reach - 0.03, side * 0.085, 0.05)], 0.085, 0.045))
        parts.append(kit.box(0.24, 0.09, 0.07, "figure", 0.025).moved(x=reach + 0.03, y=side * 0.085))
        parts.append(limb([(0, side * 0.2, 1.38), (-reach * 0.3, side * 0.24, 1.1), (-reach * 0.6 + 0.06, side * 0.22, 0.84)], 0.05, 0.032))
    return join(*parts)


def loft_round(kit, points, r0, r1):
    last = len(points) - 1
    return join(*(kit.tube([a, b], r0 + (r1 - r0) * (i + 0.5) / last, "figure", seg=8) for i, (a, b) in enumerate(zip(points, points[1:]))))


PROPS = {
    "car": car, "suv": lambda kit: car(kit, 0.14), "bus": bus, "lamp": lamp, "bench": bench,
    "walker": lambda kit: figure(kit, 0.24), "stander": lambda kit: figure(kit, 0.05),
}


def main():
    work = pathlib.Path(sys.argv[sys.argv.index("--") + 1])
    # Rooms split long edges to hold baked light. Out here coarse occlusion is enough.
    mesh_kit.MAX_EDGE = 3.0
    for name, make in PROPS.items():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 96
        world = bpy.data.worlds.new("white")
        scene.world = world
        world.use_nodes = True
        world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
        part = make(Kit(work / "atlas.json"))
        prop = mesh_object(scene, name, part.tri, part.normal, part.uv, [diffuse_material("prop", (0.4, 0.4, 0.4))], np.zeros(part.count))
        ground = np.array([[[-40, -40, 0], [40, -40, 0], [40, 40, 0]], [[-40, -40, 0], [40, 40, 0], [-40, 40, 0]]], float)
        mesh_object(scene, "ground", ground, materials=[diffuse_material("ground", (0.3, 0.3, 0.3))])
        for other in scene.objects:
            other.select_set(other == prop)
        bpy.context.view_layer.objects.active = prop
        attribute = prop.data.color_attributes.new("light", "FLOAT_COLOR", "CORNER")
        prop.data.color_attributes.active_color = attribute
        scene.render.bake.use_pass_color = False
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
        light = np.empty(part.count * 12, np.float32)
        prop.data.color_attributes["light"].data.foreach_get("color", light)
        light = average_corners(part, light.reshape(-1, 4)[:, :3].astype(float)).reshape(-1, 3, 3).clip(0.12, 1)
        np.savez(work / f"street-{name}.npz", tri=part.tri.astype(np.float32), normal=part.normal.astype(np.float32), uv=part.uv.astype(np.float32), light=light.astype(np.float32))
        print(f"{name}: {part.count} triangles, mean occlusion {light.mean():.2f}")


main()
