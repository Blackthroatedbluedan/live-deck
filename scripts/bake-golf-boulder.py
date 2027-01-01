"""Blender script: decimate the CC0 boulder scan into a compact indexed mesh.

Output layout (little endian): uint32 vertexCount, uint32 indexCount,
int16[3 * vertexCount] positions (divide by 32767, unit radius), uint16[indexCount] indices.
"""
import array
import struct
import sys

import bpy

src, dst = sys.argv[sys.argv.index("--") + 1 :]
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
bpy.ops.import_scene.gltf(filepath=src)
obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

weld = obj.modifiers.new("weld", "WELD")
weld.merge_threshold = 0.0005
bpy.ops.object.modifier_apply(modifier="weld")
dec = obj.modifiers.new("dec", "DECIMATE")
dec.ratio = min(1.0, 950 / max(1, len(obj.data.polygons)))
bpy.ops.object.modifier_apply(modifier="dec")
tri = obj.modifiers.new("tri", "TRIANGULATE")
bpy.ops.object.modifier_apply(modifier="tri")

mesh = obj.data
pts = [(v.co.x, v.co.z, -v.co.y) for v in mesh.vertices]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]
mid = [(a + b) / 2 for a, b in zip(lo, hi)]
half = max(b - a for a, b in zip(lo, hi)) / 2
pos = array.array("h", (int(round((p[i] - mid[i]) / half * 32767)) for p in pts for i in range(3)))
idx = array.array("H", (i for f in mesh.polygons for i in f.vertices))
with open(dst, "wb") as f:
    f.write(struct.pack("<II", len(pts), len(idx)))
    f.write(pos.tobytes())
    f.write(idx.tobytes())
print("verts", len(pts), "tris", len(idx) // 3)
