"""Blender: renders four leafy branch ends from a Poly Haven tree as cut-out sprays for the city's tree cards.

blender -b --factory-startup -P foliage.py -- <work dir>
"""

import math
import pathlib
import sys

import bmesh
import bpy
import numpy as np

SOURCE = pathlib.Path("/tmp/live-deck-office-sources/tree_small_02/tree_small_02.gltf")
RADIUS = 0.5

work = pathlib.Path(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=str(SOURCE))
tree = next(o for o in bpy.data.objects if o.type == "MESH")
mesh = tree.data

centres = np.empty(len(mesh.polygons) * 3, np.float32)
mesh.polygons.foreach_get("center", centres)
centres = centres.reshape(-1, 3)
low, high = centres.min(0), centres.max(0)
middle = (low + high) / 2
print("tree", low, high)

scene.render.engine = "CYCLES"
scene.cycles.samples = 48
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 512
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.new("white")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.5
camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.type = "ORTHO"
camera.data.ortho_scale = RADIUS * 2.75

material = np.empty(len(mesh.polygons), np.int32)
mesh.polygons.foreach_get("material_index", material)
leaves = np.array([m.name.endswith("leaves") for m in mesh.materials])[material]
thick = np.array([m.name.endswith("trunk") for m in mesh.materials])[material]
rng = np.random.default_rng(5)
shell = centres[leaves]
outer = shell[np.linalg.norm((shell - middle) / (high - low), axis=1) > 0.33]
tree.hide_render = True
camera.location = (0, -5, 0)
camera.rotation_euler = (math.pi / 2, 0, 0)


def cluster(spot):
    """One leafy branch end, moved to the origin."""
    near = ~thick & (((centres - spot) ** 2).sum(1) < RADIUS**2 * (0.6 + 0.4 * rng.random(len(centres))))
    chunk = mesh.copy()
    bm = bmesh.new()
    bm.from_mesh(chunk)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.flatnonzero(~near)], context="FACES")
    bmesh.ops.translate(bm, vec=[-float(v) for v in spot], verts=bm.verts)
    bm.to_mesh(chunk)
    bm.free()
    obj = bpy.data.objects.new("chunk", chunk)
    scene.collection.objects.link(obj)
    return obj


clusters = [cluster(outer[rng.integers(len(outer))]) for _ in range(6)]
for k in range(4):
    for obj in clusters:
        obj.rotation_euler = tuple(rng.uniform(0, 2 * math.pi, 3))
        obj.location = (rng.uniform(-0.22, 0.22), rng.uniform(-0.3, 0.3), rng.uniform(-0.22, 0.22))
        obj.hide_render = rng.random() < 0.2
    scene.render.filepath = str(work / f"spray{k}.png")
    bpy.ops.render.render(write_still=True)
