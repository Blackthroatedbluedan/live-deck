"""Host step between Blender and pack.mjs: welds and quantises meshes, and encodes lightmaps.

Output axes are three.js: x right, y up, z towards the viewer, with the cut at z = 0.
"""

import json
import pathlib

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, median_filter
from scipy.spatial import cKDTree

FOLIAGE, FRAME = 1, 3
LIGHT_RANGE = 4.0
BOX_MIN = np.array([-11.0, -1.0, -15.0])
BOX_SIZE = np.array([22.0, 10.0, 16.0])


def to_three(points: np.ndarray) -> np.ndarray:
    return np.stack([points[..., 0], points[..., 2], -points[..., 1]], -1)


def relight_buried(tri, normal, light):
    """Corners sunk into a neighbouring part bake black. They borrow from the nearest lit corner that faces the same way."""
    flat = light.reshape(-1, 3).copy()
    place = np.concatenate([tri.reshape(-1, 3), normal.reshape(-1, 3) * 0.4], 1)
    lit = flat.max(1) > 0.012
    if lit.all() or not lit.any():
        return light
    _, nearest = cKDTree(place[lit]).query(place[~lit], workers=-1)
    flat[~lit] = flat[lit][nearest] * 0.7
    return flat.reshape(light.shape)


def encode_light(light: np.ndarray) -> np.ndarray:
    return np.sqrt(np.clip(light / LIGHT_RANGE, 0, 1)) * 255


def snap(values: np.ndarray, step: int, top: int) -> np.ndarray:
    return np.clip((values / step).round() * step, 0, top)


def weld(tri, normal, uv, light, coarse=1):
    """Returns quantised vertex rows (12 x uint16 halves as bytes) and triangle indices."""
    # Values keep their full-width encoding but snap to coarser steps, which compress far better.
    position = snap((to_three(tri).reshape(-1, 3) - BOX_MIN) / BOX_SIZE * 65535, 4 * coarse, 65535).astype(np.uint16)
    step = 4 * coarse
    direction = (to_three(normal).reshape(-1, 3) * 127 / step).round().clip(-(127 // step), 127 // step).astype(np.int8) * step
    coords = snap(uv.reshape(-1, 2) * 65535, 8, 65535).astype(np.uint16)
    shade = snap(encode_light(light).reshape(-1, 3), 4 * coarse, 255).astype(np.uint8)
    rows = np.zeros(len(position), dtype=[("p", "<u2", 4), ("n", "i1", 4), ("t", "<u2", 2), ("l", "u1", 4)])
    rows["p"][:, :3], rows["n"][:, :3], rows["t"], rows["l"][:, :3] = position, direction, coords, shade
    unique, inverse = np.unique(rows.view(np.dtype((np.void, rows.dtype.itemsize))), return_inverse=True)
    index = inverse.ravel().reshape(-1, 3)
    unique = unique.view(rows.dtype)
    p = unique["p"][index][..., :3].astype(float)
    area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=-1)
    return unique, index[area > 0].astype(np.uint32), area > 0


def write_mesh(path: pathlib.Path, rows, index, frame_count=0) -> dict:
    with path.open("wb") as out:
        for field in "pntl":
            out.write(rows[field].tobytes())
        out.write(index.tobytes())
    return {"file": path.name, "vertices": len(rows), "triangles": len(index), "frame": int(frame_count)}


def room(work: pathlib.Path, out: pathlib.Path, name: str) -> dict:
    data, info = np.load(work / f"{name}.npz"), json.loads((work / f"{name}.json").read_text())
    data = {**data, "light": relight_buried(data["tri"], data["normal"], data["light"])}
    entry = {"clear": info["clear"], "glass": [to_three(np.array(g)).round(3).tolist() for g in info["glass"]]}
    for group, mask in (("solid", data["kind"] != FOLIAGE), ("foliage", data["kind"] == FOLIAGE)):
        if not mask.any():
            continue
        picked = [data[k][mask] for k in ("tri", "normal", "uv", "light")]
        # Frame triangles go last so the far level of detail can keep them untouched.
        order = np.argsort(data["kind"][mask] == FRAME, kind="stable")
        rows, index, kept = weld(*(a[order] for a in picked), coarse=4 if group == "foliage" else 1)
        frame = int((data["kind"][mask] == FRAME)[order][kept].sum())
        entry[group] = write_mesh(work / f"{name}-{group}.raw", rows, index, frame)
    surfaces = {}
    for i, surface in enumerate(info["surfaces"]):
        pick = data["shellSurface"] == i
        light = data["shellLight"][pick].reshape(-1, 2).astype(float).copy()
        light[:, 1] = 1 - light[:, 1]
        surfaces[surface] = {
            "position": to_three(data["shellTri"][pick]).reshape(-1).round(3).tolist(),
            "normal": to_three(data["shellNormal"][pick]).reshape(-1).round(2).tolist(),
            "tile": data["shellTile"][pick].reshape(-1).round(3).tolist(),
            "light": light.reshape(-1).round(5).tolist(),
        }
    entry["surfaces"] = surfaces
    # Path-tracing grain shows on plain floors; half a texel of blur is invisible at 40 px/m.
    calm = gaussian_filter(median_filter(data["lightmap"][::-1], size=(3, 3, 1)), (0.8, 0.8, 0))
    image = Image.fromarray(encode_light(calm).round().astype(np.uint8))
    image.save(out / f"light-{name}.webp", quality=88, method=6)
    size = (out / f"light-{name}.webp").stat().st_size // 1024
    print(f"{name}: solid {entry['solid']['triangles']} tris, foliage {entry.get('foliage', {}).get('triangles', 0)}, lightmap {size} KB")
    return entry


def prop(work: pathlib.Path, name: str) -> dict:
    data = np.load(work / f"street-{name}.npz")
    rows, index, _ = weld(data["tri"], data["normal"], data["uv"], data["light"])
    print(f"{name}: {len(index)} tris")
    return write_mesh(work / f"street-{name}.raw", rows, index)
