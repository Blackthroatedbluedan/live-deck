"""Blender: builds each floor of the tower, bakes its light with Cycles and writes raw arrays.

blender -b --factory-startup -P rooms.py -- <work dir> [room ...] [--preview]
"""

import json
import math
import pathlib
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import layouts  # noqa: E402
from kit import FOLIAGE, GLOW, Kit, join  # noqa: E402

SLAB = 0.5
LIGHTMAP = 1024
SUN_DIRECTION = (-0.52, -0.56, 0.64)
SUN_STRENGTH = 3.3
# Mean albedo of each tiling surface, for bounce light only.
ALBEDO = {
    "terrazzo": (0.72, 0.7, 0.67), "stone": (0.55, 0.53, 0.5), "carpet": (0.33, 0.34, 0.35), "darkcarpet": (0.1, 0.13, 0.18),
    "walnutfloor": (0.2, 0.11, 0.06), "oakfloor": (0.42, 0.28, 0.17), "parquet": (0.33, 0.2, 0.11), "concretefloor": (0.42, 0.41, 0.39),
    "epoxy": (0.66, 0.68, 0.69), "plaster": (0.78, 0.76, 0.72), "soffit": (0.72, 0.71, 0.68), "darksoffit": (0.5, 0.48, 0.45),
    "darkpanel": (0.09, 0.1, 0.12), "clay": (0.36, 0.16, 0.09), "brickwarm": (0.45, 0.2, 0.12), "section": (0.6, 0.59, 0.56),
    "edge": (0.62, 0.62, 0.6), "pavers": (0.45, 0.43, 0.4), "deck": (0.3, 0.19, 0.11),
}
GLOW_STRENGTH = {"lobby": 26.0, "ops": 22.0, "roof": 5.0}
# Watts of indirect light thrown up at the ceiling, spread over a grid of unseen lamps.
UPLIGHT = {"ops": 260.0}


def add_uplights(scene, watts, clear):
    spots = [(x, y) for x in (-7.5, -4.5, -1.5, 1.5, 4.5, 7.5) for y in (1.5, 4.5, 8.6)]
    for x, y in spots:
        lamp = bpy.data.objects.new("uplight", bpy.data.lights.new("uplight", "AREA"))
        lamp.data.shape, lamp.data.size, lamp.data.size_y = "RECTANGLE", 2.4, 2.4
        lamp.data.energy = watts / len(spots)
        lamp.data.color = (1.0, 0.9, 0.76)
        lamp.location = (x, y, clear - 1.3)
        lamp.rotation_euler = (math.pi, 0, 0)
        scene.collection.objects.link(lamp)


def reset(work):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 5
    scene.cycles.sample_clamp_indirect = 6
    scene.cycles.use_adaptive_sampling = False
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    env = nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(work / "sky-bake.hdr"))
    links.new(env.outputs["Color"], nodes["Background"].inputs["Color"])
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = SUN_STRENGTH
    sun.data.angle = 0.012
    sun.data.color = (1.0, 0.94, 0.84)
    sun.rotation_mode = "QUATERNION"
    sun.rotation_quaternion = (-Vector(SUN_DIRECTION)).to_track_quat("-Z", "Y")
    scene.collection.objects.link(sun)
    return scene


def diffuse_material(name, color=None, image=None, foliage=False, glow=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    shader = nodes.new("ShaderNodeEmission" if glow else "ShaderNodeBsdfDiffuse")
    if glow:
        shader.inputs["Strength"].default_value = glow
    if color:
        shader.inputs["Color"].default_value = (*color, 1)
    result = shader.outputs[0]
    if image:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = image
        uv = nodes.new("ShaderNodeUVMap")
        uv.uv_map = "atlas"
        links.new(uv.outputs[0], tex.inputs[0])
        links.new(tex.outputs["Color"], shader.inputs["Color"])
        if foliage:
            # Leaves cut their cards only for secondary rays, so every baked corner still gets light.
            clear, mix, path = nodes.new("ShaderNodeBsdfTransparent"), nodes.new("ShaderNodeMixShader"), nodes.new("ShaderNodeLightPath")
            hole, ray, both = nodes.new("ShaderNodeMath"), nodes.new("ShaderNodeMath"), nodes.new("ShaderNodeMath")
            hole.operation, ray.operation, both.operation = "LESS_THAN", "MAXIMUM", "MULTIPLY"
            links.new(tex.outputs["Alpha"], hole.inputs[0])
            hole.inputs[1].default_value = 0.5
            links.new(path.outputs["Is Shadow Ray"], ray.inputs[0])
            links.new(path.outputs["Is Diffuse Ray"], ray.inputs[1])
            links.new(hole.outputs[0], both.inputs[0])
            links.new(ray.outputs[0], both.inputs[1])
            links.new(both.outputs[0], mix.inputs[0])
            links.new(shader.outputs[0], mix.inputs[1])
            links.new(clear.outputs[0], mix.inputs[2])
            result = mix.outputs[0]
    links.new(result, out.inputs[0])
    return mat


def mesh_object(scene, name, tri, normal=None, uv=None, materials=(), slots=None):
    count = len(tri)
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(count * 3)
    mesh.vertices.foreach_set("co", tri.astype(np.float32).ravel())
    mesh.loops.add(count * 3)
    mesh.loops.foreach_set("vertex_index", np.arange(count * 3, dtype=np.int32))
    mesh.polygons.add(count)
    mesh.polygons.foreach_set("loop_start", np.arange(count, dtype=np.int32) * 3)
    if uv is not None:
        mesh.uv_layers.new(name="atlas").uv.foreach_set("vector", uv.astype(np.float32).ravel())
    for material in materials:
        mesh.materials.append(material)
    if slots is not None:
        mesh.polygons.foreach_set("material_index", slots.astype(np.int32))
    mesh.update()
    if normal is not None:
        mesh.polygons.foreach_set("use_smooth", np.ones(count, bool))
        mesh.normals_split_custom_set(normal.reshape(-1, 3).astype(np.float32))
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def pack_lightmap(quads):
    """Shelf-packs quad rectangles into the unit square at the largest density that fits."""
    gap = 4
    sizes = [(np.linalg.norm(q["u"]) * q["density"], np.linalg.norm(q["v"]) * q["density"]) for q in quads]
    density = 90.0
    while True:
        rects = [(max(4, round(w * density)), max(4, round(h * density))) for w, h in sizes]
        order = sorted(range(len(rects)), key=lambda i: -min(rects[i]))
        x = y = gap
        shelf = 0
        placed, fits = {}, True
        for i in order:
            w, h = rects[i]
            turned = h > w
            if turned:
                w, h = h, w
            if x + w + gap > LIGHTMAP:
                x, y, shelf = gap, y + shelf + gap, 0
            if w + 2 * gap > LIGHTMAP or y + h + gap > LIGHTMAP:
                fits = False
                break
            placed[i] = (x, y, w, h, turned)
            x += w + gap
            shelf = max(shelf, h)
        if fits:
            return placed, density
        density *= 0.97


def shell_arrays(quads):
    placed, density = pack_lightmap(quads)
    print(f"  lightmap {density:.0f} px/m for {len(quads)} surfaces")
    tri, light, tile, normal = [], [], [], []
    for i, q in enumerate(quads):
        o, u, v = (np.array(q[k], float) for k in "ouv")
        x, y, w, h, turned = placed[i]
        corners = [o, o + u, o + u + v, o + v]
        st = [(0, 0), (1, 0), (1, 1), (0, 1)]
        lm = [((x + (t if turned else s) * w) / LIGHTMAP, (y + (s if turned else t) * h) / LIGHTMAP) for s, t in st]
        lengths = np.linalg.norm(u), np.linalg.norm(v)
        # World-anchored tiling keeps grain continuous between neighbouring quads.
        ua, va = u / lengths[0], v / lengths[1]
        metres = [(float(c @ ua), float(c @ va)) for c in corners]
        n = np.cross(u, v)
        n /= np.linalg.norm(n)
        for face in ((0, 1, 2), (0, 2, 3)):
            tri.append([corners[k] for k in face])
            light.append([lm[k] for k in face])
            tile.append([metres[k] for k in face])
            normal.append([n] * 3)
    return np.array(tri), np.array(light), np.array(tile), np.array(normal)


def average_corners(part, light):
    """Corners that share a position and normal share one light value, which also removes noise."""
    key = np.concatenate([(part.tri.reshape(-1, 3) * 400).round(), (part.normal.reshape(-1, 3) * 6).round()], 1).astype(np.int64)
    _, inverse = np.unique(key, axis=0, return_inverse=True)
    inverse = inverse.ravel()
    total = np.stack([np.bincount(inverse, light[:, c]) for c in range(3)], 1)
    return (total / np.bincount(inverse)[:, None])[inverse]


def build_room(name, work, preview):
    started = time.time()
    scene = reset(work)
    kit = Kit(work / "atlas.json")
    shell = layouts.Shell()
    make, clear = layouts.ROOMS[name]
    part = join(*make(kit, shell, clear, SLAB))
    print(f"{name}: {part.count} triangles, {time.time() - started:.0f}s to model")

    atlas = bpy.data.images.load(str(work / "atlas-color.png"))
    glow = GLOW_STRENGTH.get(name, 27.0)
    is_screen = np.zeros(part.count, bool)
    for slot in ("screen0", "screen1", "screen2", "screen3"):
        u0, v0, u1, v1 = kit.slots[slot]
        mid = part.uv.mean(1)
        is_screen |= (mid[:, 0] > u0) & (mid[:, 0] < u1) & (mid[:, 1] > v0) & (mid[:, 1] < v1)
    slots = np.where(part.kind == FOLIAGE, 1, np.where(part.kind == GLOW, np.where(is_screen, 3, 2), 0))
    flipped = part.uv.copy()
    flipped[..., 1] = 1 - flipped[..., 1]
    furniture = mesh_object(scene, "furniture", part.tri, part.normal, flipped, [
        diffuse_material("solid", image=atlas), diffuse_material("leaf", image=atlas, foliage=True),
        diffuse_material("glow", image=atlas, glow=glow), diffuse_material("screen", image=atlas, glow=0.9),
    ], slots)

    names = sorted({q["material"] for q in shell.quads})
    tri, light_uv, tile_uv, normal = shell_arrays(shell.quads)
    surface = np.repeat([names.index(q["material"]) for q in shell.quads], 2)
    image = bpy.data.images.new("lightmap", LIGHTMAP, LIGHTMAP, float_buffer=True)
    materials = [diffuse_material(n, ALBEDO[n]) for n in names]
    for mat in materials:
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        mat.node_tree.nodes.active = node
    shell_object = mesh_object(scene, "shell", tri, None, light_uv, materials, surface)

    # Surroundings: a pale ground far below and, for interiors, the slab of the floor above and below.
    ground = np.array([[[-300, -300, -24], [300, -300, -24], [300, 300, -24]], [[-300, -300, -24], [300, 300, -24], [-300, 300, -24]]], float)
    mesh_object(scene, "ground", ground, materials=[diffuse_material("ground", (0.26, 0.27, 0.25))])
    if name != "roof":
        top = np.array([[[-10, 0, clear + SLAB], [10, 0, clear + SLAB], [10, 14, clear + SLAB]], [[-10, 0, clear + SLAB], [10, 14, clear + SLAB], [-10, 14, clear + SLAB]]], float)
        mesh_object(scene, "above", top, materials=[diffuse_material("above", (0.5, 0.5, 0.5))])

    if name in UPLIGHT:
        add_uplights(scene, UPLIGHT[name], clear)

    if preview:
        render_preview(scene, name, work, clear)
        return

    bake = scene.render.bake
    bake.use_pass_direct = bake.use_pass_indirect = True
    bake.use_pass_color = False
    bake.margin = 3

    def select(obj):
        for other in scene.objects:
            other.select_set(other == obj)
        bpy.context.view_layer.objects.active = obj

    select(shell_object)
    scene.cycles.samples = 256
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="IMAGE_TEXTURES")
    pixels = np.empty(LIGHTMAP * LIGHTMAP * 4, np.float32)
    image.pixels.foreach_get(pixels)
    print(f"  lightmap baked at {time.time() - started:.0f}s")

    select(furniture)
    attribute = furniture.data.color_attributes.new("light", "FLOAT_COLOR", "CORNER")
    furniture.data.color_attributes.active_color = attribute
    scene.cycles.samples = 96
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
    light = np.empty(part.count * 12, np.float32)
    furniture.data.color_attributes["light"].data.foreach_get("color", light)
    light = average_corners(part, light.reshape(-1, 4)[:, :3].astype(float)).reshape(-1, 3, 3)
    light[part.kind == GLOW] = np.where(is_screen[part.kind == GLOW][:, None, None], 1.0, 2.6)
    print(f"  furniture baked at {time.time() - started:.0f}s, mean {light.mean():.2f}")

    np.savez(
        work / f"{name}.npz", tri=part.tri.astype(np.float32), normal=part.normal.astype(np.float32), uv=part.uv.astype(np.float32),
        kind=part.kind.astype(np.uint8), light=light.astype(np.float32), shellTri=tri.astype(np.float32), shellNormal=normal.astype(np.float32),
        shellTile=tile_uv.astype(np.float32), shellLight=light_uv.astype(np.float32), shellSurface=surface.astype(np.uint8),
        lightmap=pixels.reshape(LIGHTMAP, LIGHTMAP, 4)[..., :3],
    )
    (work / f"{name}.json").write_text(json.dumps({"surfaces": names, "glass": shell.glass, "clear": clear}))


def render_preview(scene, name, work, clear):
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.sensor_fit = "VERTICAL"
    camera.data.angle = math.radians(44)
    camera.location = (1.6, -8.2, 3.2)
    camera.rotation_euler = (math.radians(86), 0, math.radians(7))
    scene.render.resolution_x, scene.render.resolution_y = 960, 570
    scene.cycles.samples = 20
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.render.filepath = str(work / f"preview-{name}.png")
    bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    work = pathlib.Path(args[0])
    preview = "--preview" in args
    for name in [a for a in args[1:] if not a.startswith("--")] or list(layouts.ROOMS):
        build_room(name, work, preview)


if __name__ == "__main__":
    main()
