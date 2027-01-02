"""Mesh kit for the office rooms: small parametric parts and Poly Haven models, all mapped onto the shared atlas.

Runs inside Blender. Units are metres; x is right, y is depth into the building, z is up.
"""

import json
import math
import pathlib
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

CACHE = pathlib.Path("/tmp/live-deck-office-sources")
SWATCHES = {"oak", "walnut", "boucle", "felt", "leather", "cast"}
SOLID, FOLIAGE, GLOW = 0, 1, 2
MAX_EDGE = 0.55


class Part:
    """Triangle soup with per-corner normals and atlas UVs."""

    def __init__(self, tri, normal, uv, kind):
        self.tri, self.normal, self.uv, self.kind = tri, normal, uv, kind

    @property
    def count(self):
        return len(self.tri)

    def moved(self, x=0.0, y=0.0, z=0.0, turn=0.0, scale=1.0, tilt=0.0):
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(turn), 4, "Z") @ Matrix.Rotation(math.radians(tilt), 4, "X")
        rot = np.array(m.to_3x3())
        s = np.array(scale if isinstance(scale, tuple) else (scale,) * 3)
        n = (self.normal / s) @ rot.T
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
        return Part((self.tri * s) @ rot.T + np.array(m.translation), n, self.uv, self.kind)


def join(*parts):
    flat = [p for p in parts if p is not None]
    return Part(*(np.concatenate([getattr(p, k) for p in flat]) for k in ("tri", "normal", "uv", "kind")))


class Kit:
    def __init__(self, atlas_json):
        self.slots = json.loads(pathlib.Path(atlas_json).read_text())
        self.models = {}

    def slot_uv(self, name, uv):
        u0, v0, u1, v1 = self.slots[name]
        return np.stack([u0 + (u1 - u0) * uv[..., 0], v0 + (v1 - v0) * (1 - uv[..., 1])], -1)

    def from_bmesh(self, bm, paint, smooth=40.0, kind=SOLID):
        for _ in range(7):
            edges = [e for e in bm.edges if e.calc_length() > MAX_EDGE]
            if not edges:
                break
            bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True)
        mesh = bpy.data.meshes.new("part")
        bm.to_mesh(mesh)
        bm.free()
        mesh.shade_smooth()
        if smooth < 180:
            mesh.set_sharp_from_angle(angle=math.radians(smooth))
        tri, normal, _, _ = mesh_arrays(mesh)
        bpy.data.meshes.remove(mesh)
        if paint in SWATCHES:
            face = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
            axis = np.argmax(np.abs(face), -1)
            low, high = tri.reshape(-1, 3).min(0), tri.reshape(-1, 3).max(0)
            span = max(1.0, float((high - low).max()))
            pick = np.array([[1, 2], [0, 2], [0, 1]])[axis]
            local = (tri - low) / span
            uv = np.take_along_axis(local, np.repeat(pick[:, None, :], 3, 1), -1)
        else:
            uv = np.full((len(tri), 3, 2), 0.5)
        return Part(tri, normal, self.slot_uv(paint, uv), np.full(len(tri), kind))

    def box(self, w, d, h, paint, bevel=0.0, seg=1, kind=SOLID, z=0.0):
        """Box standing on z, centred in x and y."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
        bmesh.ops.translate(bm, vec=(0, 0, z + h / 2), verts=bm.verts)
        if bevel:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, 0.49 * min(w, d, h)), segments=seg, affect="EDGES", profile=0.5)
        return self.from_bmesh(bm, paint, 60 if seg > 1 else 35, kind)

    def cushion(self, w, d, h, paint, z=0.0, puff=0.35):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(h, w, d) * puff, segments=3, affect="EDGES", profile=0.5)
        for v in bm.verts:
            edge = max(abs(v.co.x) * 2 / w, abs(v.co.y) * 2 / d)
            v.co.z *= 1.06 - 0.12 * edge**3
        bmesh.ops.translate(bm, vec=(0, 0, z + h / 2), verts=bm.verts)
        return self.from_bmesh(bm, paint, 180)

    def cylinder(self, r, h, paint, z=0.0, seg=16, top=None, kind=SOLID, bevel=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if top is None else top, depth=h)
        bmesh.ops.translate(bm, vec=(0, 0, z + h / 2), verts=bm.verts)
        if bevel:
            rims = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
            bmesh.ops.bevel(bm, geom=rims, offset=bevel, segments=2, affect="EDGES", profile=0.5)
        return self.from_bmesh(bm, paint, 45, kind)

    def tube(self, points, r, paint, seg=8, closed=False, kind=SOLID):
        """Round bar along a polyline."""
        pts = [Vector(p) for p in points]
        bm = bmesh.new()
        rings = []
        side = None
        for i, p in enumerate(pts):
            before = pts[i - 1] if i or closed else p
            after = pts[(i + 1) % len(pts)] if i < len(pts) - 1 or closed else p
            t = (after - before).normalized()
            if side is None:
                side = t.orthogonal().normalized()
            side = (side - t * side.dot(t)).normalized()
            up = t.cross(side)
            rings.append([bm.verts.new(p + (side * math.cos(a) + up * math.sin(a)) * r) for a in (2 * math.pi * k / seg for k in range(seg))])
        count = len(rings) if closed else len(rings) - 1
        for i in range(count):
            a, b = rings[i], rings[(i + 1) % len(rings)]
            for k in range(seg):
                bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
        if not closed:
            bm.faces.new(rings[0][::-1])
            bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.from_bmesh(bm, paint, 50, kind)

    def lathe(self, profile, paint, seg=20, kind=SOLID):
        """Revolves (radius, height) pairs around z."""
        bm = bmesh.new()
        rings = [[bm.verts.new((r * math.cos(a), r * math.sin(a), h)) for a in (2 * math.pi * k / seg for k in range(seg))] for r, h in profile]
        for a, b in zip(rings, rings[1:]):
            for k in range(seg):
                bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.from_bmesh(bm, paint, 55, kind)

    def slab(self, outline, h, paint, z=0.0, bevel=0.0):
        """Extruded polygon."""
        bm = bmesh.new()
        base = bm.faces.new([bm.verts.new((x, y, z)) for x, y in outline])
        if base.calc_area() and base.normal.z > 0:
            base.normal_flip()
        top = bmesh.ops.extrude_face_region(bm, geom=[base])["geom"]
        bmesh.ops.translate(bm, vec=(0, 0, h), verts=[g for g in top if isinstance(g, bmesh.types.BMVert)])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel:
            rims = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
            bmesh.ops.bevel(bm, geom=rims, offset=bevel, segments=2, affect="EDGES", profile=0.5)
        return self.from_bmesh(bm, paint, 40)

    def card(self, w, h, slot, z=0.0, y=0.0, kind=GLOW):
        """Upright picture facing -y."""
        corners = np.array([[-w / 2, y, z], [w / 2, y, z], [w / 2, y, z + h], [-w / 2, y, z + h]])
        uv = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], float)
        order = [[0, 1, 2], [0, 2, 3]]
        normal = np.tile([0.0, -1.0, 0.0], (2, 3, 1))
        return Part(corners[order], normal, self.slot_uv(slot, uv[order]), np.full(2, kind))

    def model(self, slug, budget, only=None, scale=1.0, wanted=None):
        """Poly Haven model, decimated to about `budget` triangles, standing on z = 0 at its centre."""
        key = (slug, budget, only, scale, wanted)
        if key in self.models:
            return self.models[key]
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(CACHE / slug / f"{slug}.gltf"))
        fresh = [o for o in bpy.data.objects if o not in before]
        gltf = json.loads((CACHE / slug / f"{slug}.gltf").read_text())
        names = [m["name"] for m in gltf["materials"]]
        meshes = [o for o in fresh if o.type == "MESH" and (wanted is None or o.name.split(".")[0].endswith(wanted))]
        total = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
        parts = []
        bpy.context.view_layer.update()
        for o in meshes:
            material = o.data.materials[0].name.split(".")[0]
            index = names.index(material)
            if only is not None and index not in only:
                continue
            slot = f"{slug}:{index}"
            tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
            share = budget * tris / total
            if slug in {"potted_plant_02", "pachira_aquatica_01"}:
                share = budget * (0.72 if index == 1 else 0.28)
            if share < tris:
                weld = o.modifiers.new("weld", "WELD")
                weld.merge_threshold = 0.0004
                mod = o.modifiers.new("lod", "DECIMATE")
                mod.ratio = share / tris
                mod.use_collapse_triangulate = True
            evaluated = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
            mesh = evaluated.to_mesh()
            tri, normal, uv, _ = mesh_arrays(mesh)
            world = np.array(o.matrix_world)
            tri = tri @ world[:3, :3].T + world[:3, 3]
            normal = normal @ np.linalg.inv(world[:3, :3])
            normal /= np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-9)
            evaluated.to_mesh_clear()
            leafy = slug in {"calathea_orbifolia_01", "fern_02", "shrub_04"} or (slug in {"potted_plant_02", "pachira_aquatica_01"} and index == 1)
            uv = uv - np.floor(uv.min(1, keepdims=True) + 1e-4)
            if slot in self.slots:
                mapped = self.slot_uv(slot, np.clip(uv, 0, 1))
            else:
                mapped = self.slot_uv("white", np.full_like(uv, 0.5))
            parts.append(Part(tri, normal, mapped, np.full(len(tri), FOLIAGE if leafy else SOLID)))
        for o in fresh:
            bpy.data.objects.remove(o, do_unlink=True)
        part = join(*parts)
        low, high = part.tri.reshape(-1, 3).min(0), part.tri.reshape(-1, 3).max(0)
        centre = (low + high) / 2
        if (part.kind == FOLIAGE).any():
            # Plants stand on their stem, not on the middle of their spread.
            points = part.tri.reshape(-1, 3)
            centre = points[points[:, 2] < low[2] + 0.06 * (high[2] - low[2])].mean(0)
        part.tri = (part.tri - np.array([centre[0], centre[1], low[2]])) * scale
        size = (high - low) * scale
        print(f"  {slug}: {total} -> {part.count} tris, {size.round(2)}")
        self.models[key] = part
        return part


def mesh_arrays(mesh):
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    loops = np.empty(count * 3, np.int32)
    mesh.loop_triangles.foreach_get("loops", loops)
    vertex = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", vertex)
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    normals = np.empty(len(mesh.loops) * 3, np.float32)
    mesh.corner_normals.foreach_get("vector", normals)
    uv = None
    if mesh.uv_layers:
        uv = np.empty(len(mesh.loops) * 2, np.float32)
        mesh.uv_layers[0].uv.foreach_get("vector", uv)
        uv = uv.reshape(-1, 2)[loops].reshape(-1, 3, 2).astype(float)
    return (co.reshape(-1, 3)[vertex[loops]].reshape(-1, 3, 3).astype(float), normals.reshape(-1, 3)[loops].reshape(-1, 3, 3).astype(float), uv, loops)


def scatter(seed):
    return random.Random(seed)
