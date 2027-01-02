#!/usr/bin/env python3
"""Download CC0 sources for the assembly world and bake them into worlds/assembly/assets/.

Needs: pip install pillow numpy, and `npm install` (scripts/assembly/unpack.mjs decodes the glTF files).
Run:   python3 scripts/bake-assembly-assets.py
Licences are listed in worlds/assembly/ASSETS.md.

factory.bin is gzip over: uint32 header length, JSON header, then 4-byte aligned blocks.
Each mesh block holds uint16 positions, int8 normals, uint16 uvs or uint8 colours, and uint16 indices.
"""
import colorsys
import gzip
import hashlib
import io
import json
import pathlib
import struct
import subprocess
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "worlds" / "assembly" / "assets"
CACHE = pathlib.Path(tempfile.gettempdir()) / "live-deck-assembly-sources"
OUT.mkdir(parents=True, exist_ok=True)
CACHE.mkdir(parents=True, exist_ok=True)

HDRI = "hangar_interior"
SKY = "kloofendal_48d_partly_cloudy_puresky"
FLOOR = "concrete_floor_worn_001"

# name in the pack: (tevy slug, level of detail, largest texture side)
PROPS = {
    "conveyor": ("conveyor-roller-straight", 2, 512),
    "conveyorEnd": ("conveyor-end-stop", 2, 512),
    "forklift": ("forklift", 2, 512),
    "machines": ("cnc-machine-set", 2, 512),
    "controlRoom": ("control-room", 2, 512),
    "racking": ("pallet-racking", 2, 512),
    "load": ("wrapped-pallet-load", 1, 384),
    "pallet": ("wooden-pallet", 0, 384),
    "crate": ("wooden-crate", 1, 256),
    "bench": ("tool-chest-bench", 2, 512),
    "hood": ("fume-hood", 2, 384),
    "gantry": ("pit-gantry", 2, 64),
    "drum": ("steel-drum-yellow", 2, 192),
    "cone": ("traffic-cone", 2, 128),
    "cabinet": ("junction-cabinet", 1, 256),
    "boxes": ("cardboard-moving-boxes", 1, 512),
}
SOURCES = {(s, l) for s, l, _ in PROPS.values()} | {
    ("factory-hall", 1), ("robot-arm", 0), ("engine-hoist-stand", 1), ("engine-hoist-stand", 2), ("cardboard-boxes", 1), ("big-screen", 1),
}


def fetch(url, name):
    path = CACHE / name
    if not path.exists():
        req = urllib.request.Request(url, headers={"User-Agent": "live-deck-asset-bake/1.0"})
        path.write_bytes(urllib.request.urlopen(req, timeout=180).read())
    return path


def save_jpg(img, name, quality=80):
    img.save(OUT / name, quality=quality, optimize=True, progressive=True)
    print(f"{name}: {img.size} {(OUT / name).stat().st_size // 1024} KB")


def polyhaven_files(slug):
    return json.loads(fetch(f"https://api.polyhaven.com/files/{slug}", f"{slug}.json").read_text())


def read_rgbe(raw):
    head, rest = raw.split(b"\n\n", 1)
    line, data = rest.split(b"\n", 1)
    parts = line.split()
    h, w = int(parts[1]), int(parts[3])
    buf = np.frombuffer(data, dtype=np.uint8)
    out = np.zeros((h, w, 4), np.uint8)
    p = 0
    for y in range(h):
        assert buf[p] == 2 and buf[p + 1] == 2
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(buf[p])
                p += 1
                if n > 128:
                    out[y, x : x + n - 128, c] = buf[p]
                    p += 1
                    x += n - 128
                else:
                    out[y, x : x + n, c] = buf[p : p + n]
                    p += n
                    x += n
    scale = np.ldexp(1.0, out[..., 3].astype(int) - 136)
    return out[..., :3].astype(np.float32) * scale[..., None]


def write_rgbe(rgb, path):
    h, w, _ = rgb.shape
    m = np.maximum(rgb.max(axis=2), 1e-9)
    mant, ex = np.frexp(m)
    f = mant * 256.0 / m
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = np.clip(rgb * f[..., None], 0, 255)
    out[..., 3] = ex + 128
    body = bytearray()
    for y in range(h):
        body += bytes([2, 2, w >> 8, w & 255])
        for c in range(4):
            row = out[y, :, c].tobytes()
            for i in range(0, w, 128):
                chunk = row[i : i + 128]
                body += bytes([len(chunk)]) + chunk
    path.write_bytes(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n" + f"-Y {h} +X {w}\n".encode() + bytes(body))
    print(f"{path.name}: {w}x{h} {path.stat().st_size // 1024} KB")

# ---------------------------------------------------------------- colour

def hsv_of(rgb):
    """rgb float 0..1 -> hue in degrees, saturation, value."""
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = np.maximum(mx - mn, 1e-6)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, (mx - mn) / np.maximum(mx, 1e-6), mx


def rgb_of(h, s, v):
    h = (h % 360) / 60
    i = np.floor(h).astype(int) % 6
    f = h - np.floor(h)
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    out = np.zeros(h.shape + (3,), np.float32)
    for k, (a, b, c) in enumerate([(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)]):
        m = i == k
        out[m] = np.stack([a[m], b[m], c[m]], -1)
    return out


def no_teal(rgb):
    """The world has no teal or cyan: such pixels become a muted steel blue."""
    h, s, v = hsv_of(rgb)
    m = (h > 140) & (h < 208) & (s > 0.12)
    if not m.any():
        return rgb
    return np.where(m[..., None], rgb_of(np.full_like(h, 218), np.minimum(s, 0.55), v), rgb)


def no_teal_colour(c):
    peak = max(max(c[:3]), 1e-6)
    h, s, _ = colorsys.rgb_to_hsv(*[x / peak for x in c[:3]])
    if 140 < h * 360 < 208 and s > 0.12:
        return [round(x * peak, 3) for x in colorsys.hsv_to_rgb(218 / 360, min(s, 0.6), 1)]
    return [round(x, 3) for x in c[:3]]


def to_linear(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(np.asarray(c, np.float32), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


# ---------------------------------------------------------------- sources

def unpack(src):
    slug, lod = src
    meta = json.loads(fetch(f"https://tevy.dev/models/{slug}.json", f"{slug}.json").read_text())
    assert meta["license"] == "CC0-1.0", slug
    glb = fetch(f"https://tevy.dev/models/{slug}/v1/lod{lod}.glb", f"{slug}-{lod}.glb")
    out = CACHE / f"u-{slug}-{lod}"
    if not (out / "scene.json").exists():
        subprocess.run(["node", str(ROOT / "scripts/assembly/unpack.mjs"), str(glb), str(out)], check=True)
    return out


class Source:
    def __init__(self, slug, lod):
        self.dir = unpack((slug, lod))
        g = json.loads((self.dir / "scene.json").read_text())
        blob = (self.dir / "scene.bin").read_bytes()
        self.nodes, self.prims, self.materials, self.images = g["nodes"], g["prims"], g["materials"], g["images"]
        for p in self.prims:
            for k, w, t in (("pos", 3, "f4"), ("nor", 3, "f4"), ("uv", 2, "f4"), ("idx", 3, "u4")):
                o, c = p[k]
                p[k] = np.frombuffer(blob, t, c, o).reshape(-1, w).copy()
            p["name"] = self.nodes[p["node"]]["name"]
            p["mat"] = self.materials[p["material"]]

    def image(self, i):
        m = self.images[i]
        return Image.frombytes("RGBA", (m["width"], m["height"]), (self.dir / f"img{i}.rgba").read_bytes())

    def origin(self, name):
        return np.array(next(n["origin"] for n in self.nodes if n["name"] == name), np.float32)


def components(p):
    """Label of the connected piece each triangle belongs to."""
    _, inv = np.unique(np.round(p["pos"], 3), axis=0, return_inverse=True)
    inv = inv.ravel()
    parent = list(range(inv.max() + 1))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    tris = inv[p["idx"]]
    for a, b, c in tris:
        ra = find(a)
        parent[find(b)] = ra
        parent[find(c)] = ra
    return np.array([find(a) for a in tris[:, 0]])


def keep(p, mask):
    idx = p["idx"][mask]
    used, remap = np.unique(idx, return_inverse=True)
    out = dict(p)
    for k in ("pos", "nor", "uv", "col"):
        if k in p:
            out[k] = p[k][used]
    out["idx"] = remap.reshape(-1, 3).astype(np.uint32)
    return out


def keep_pieces(p, test):
    """Keeps the connected pieces whose bounds pass test(min, max)."""
    lab = components(p)
    v = p["pos"][p["idx"]]
    mask = np.zeros(len(lab), bool)
    for l in np.unique(lab):
        sel = lab == l
        pts = v[sel].reshape(-1, 3)
        if test(pts.min(0), pts.max(0)):
            mask |= sel
    return keep(p, mask)


def moved(p, by):
    return {**p, "pos": (p["pos"] - np.asarray(by, np.float32)).astype(np.float32)}


def grounded(prims):
    v = np.concatenate([p["pos"] for p in prims])
    lo, hi = v.min(0), v.max(0)
    return [moved(p, [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]) for p in prims]


def merge(prims, keys=("pos", "nor", "uv")):
    out = {k: np.concatenate([p[k] for p in prims]) for k in keys}
    base, idx = 0, []
    for p in prims:
        idx.append(p["idx"] + base)
        base += len(p["pos"])
    out["idx"] = np.concatenate(idx).astype(np.uint32)
    return out


# ---------------------------------------------------------------- pack

class Pack:
    def __init__(self):
        self.blob = bytearray()
        self.head = {"images": [], "materials": [], "models": {}}
        self.seen = {}

    def put(self, data):
        self.blob += b"\0" * (-len(self.blob) % 4)
        at = len(self.blob)
        self.blob += data
        return at

    def image(self, img, side, colour=True, alpha=False):
        img = img.convert("RGBA" if alpha else "RGB")
        if max(img.size) > side:
            k = side / max(img.size)
            img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
        if colour:
            a = np.asarray(img).astype(np.float32) / 255
            a = np.concatenate([no_teal(a[..., :3]), a[..., 3:]], -1)
            img = Image.fromarray((a * 255 + 0.5).astype(np.uint8))
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=82, method=6)
        data = buf.getvalue()
        key = hashlib.md5(data).hexdigest()
        if key not in self.seen:
            self.seen[key] = len(self.head["images"])
            self.head["images"].append([self.put(data), len(data)])
        return self.seen[key]

    def material(self, **m):
        key = json.dumps(m, sort_keys=True)
        if key not in self.seen:
            self.seen[key] = len(self.head["materials"])
            self.head["materials"].append(m)
        return self.seen[key]

    def mesh(self, p, mat, colours=False):
        pos = p["pos"].astype(np.float64)
        lo, span = pos.min(0), np.maximum(pos.max(0) - pos.min(0), 1e-4)
        m = {"mat": mat, "n": len(pos), "i": p["idx"].size, "lo": [round(float(x), 5) for x in lo], "span": [round(float(x), 5) for x in span]}
        m["pos"] = self.put(np.round((pos - lo) / span * 65535).astype("<u2").tobytes())
        m["nor"] = self.put(np.round(np.clip(p["nor"], -1, 1) * 127).astype("i1").tobytes())
        if colours:
            m["col"] = self.put(np.round(to_srgb(p["col"]) * 255).astype("u1").tobytes())
        else:
            uv = p["uv"].astype(np.float64)
            ulo, uspan = uv.min(0), np.maximum(uv.max(0) - uv.min(0), 1e-4)
            m["uv"] = self.put(np.round((uv - ulo) / uspan * 65535).astype("<u2").tobytes())
            m["uvr"] = [round(float(x), 5) for x in (*ulo, *uspan)]
        wide = len(pos) > 65535
        if wide:
            m["wide"] = True
        m["idx"] = self.put(p["idx"].astype("<u4" if wide else "<u2").tobytes())
        return m

    def save(self, path):
        head = json.dumps(self.head, separators=(",", ":")).encode()
        head += b" " * (-len(head) % 4)
        raw = struct.pack("<I", len(head)) + head + bytes(self.blob)
        path.write_bytes(gzip.compress(raw, 9, mtime=0))
        tris = sum(m["i"] // 3 for model in self.head["models"].values() for part in model.values() for m in part["meshes"])
        print(f"{path.name}: {path.stat().st_size // 1024} KB, {tris} triangles, {len(self.head['materials'])} materials")


def flat_colour(p, colour):
    return {**p, "col": np.tile(np.asarray(colour, np.float32), (len(p["pos"]), 1))}


def part_meshes(pack, src, prims, side, normals=False, named=False, tweak=None):
    """Merges a part's primitives per material. Untextured ones share a vertex-coloured material."""
    groups, flat, glow = {}, [], []
    for p in prims:
        if not len(p["idx"]):
            continue
        m = p["mat"]
        if m["map"] is None and not named:
            peak = max(m["emissive"])
            if peak > 0.05:
                glow.append(flat_colour(p, no_teal_colour([c / peak for c in m["emissive"]])))
            elif not m["glass"]:
                flat.append(flat_colour(p, no_teal_colour(m["color"])))
            continue
        groups.setdefault(p["material"], []).append(p)
    meshes = []
    for group in groups.values():
        m = group[0]["mat"]
        spec = {"rough": round(m["rough"], 2), "metal": round(m["metal"], 2)}
        if m["double"]:
            spec["double"] = True
        if named:
            spec["name"] = m["name"].replace("_factory-hall", "")
        if m["map"] is not None:
            spec["map"] = pack.image(src.image(m["map"]), side)
            if normals and m["normal"] is not None:
                spec["normal"] = pack.image(src.image(m["normal"]), side, colour=False)
            if m["orm"] is not None:
                orm = np.asarray(src.image(m["orm"]).convert("RGB")).reshape(-1, 3).mean(0) / 255
                spec["rough"] = round(float(orm[1]) * m["rough"], 2)
                spec["metal"] = round(float(orm[2]) * m["metal"], 2)
        else:
            spec["color"] = no_teal_colour(m["color"])
        if tweak:
            spec = tweak(spec)
        meshes.append(pack.mesh(merge(group), pack.material(**spec)))
    if flat:
        meshes.append(pack.mesh(merge(flat, ("pos", "nor", "col")), pack.material(rough=0.4, metal=0.2, vc=True, double=True), True))
    if glow:
        meshes.append(pack.mesh(merge(glow, ("pos", "nor", "col")), pack.material(glow=True, vc=True), True))
    return meshes


def single(pack, name, src, prims, side, **kw):
    pack.head["models"][name] = {"body": {"at": [0, 0, 0], "meshes": part_meshes(pack, src, prims, side, **kw)}}


# ---------------------------------------------------------------- models

def bake_hall(pack):
    src = Source("factory-hall", 1)

    def tweak(spec):
        spec["metal"] = min(spec["metal"], 0.3)
        return spec

    def named(n):
        return [p for p in src.prims if p["name"] == n]

    drop = {"wall_factory-hall", "roof_factory-hall", "floor_factory-hall"}
    shell = []
    for n in ("shell", "structure", "services", "back_doors", "lights"):
        for p in named(n):
            if p["mat"]["name"] in drop:
                continue
            if p["mat"]["name"].startswith("plinth"):
                p = keep_pieces(p, lambda lo, hi: lo[2] < 19.9 and hi[1] > 0.1)
            shell.append(p)
    single(pack, "hall", src, shell, 512, named=True, tweak=tweak)
    # High-bay fittings on their own, so the runtime can hang more of them over the line.
    lamp = [keep(p, (p["pos"][p["idx"]].mean(1)[:, 0] > 0) & (np.abs(p["pos"][p["idx"]].mean(1)[:, 2] - 3.28) < 2)) for p in named("lights")]
    v = np.concatenate([p["pos"] for p in lamp if len(p["pos"])])
    c = (v.min(0) + v.max(0)) / 2
    single(pack, "lamp", src, [moved(p, [c[0], v[:, 1].min(), c[2]]) for p in lamp if len(p["pos"])], 128, named=True, tweak=tweak)

    bridge, trolley, hook = src.origin("crane_bridge"), src.origin("crane_trolley"), src.origin("crane_hook")
    # The pendant cable hangs to head height; leave it off so nothing dangles through the camera's path.
    body = [keep_pieces(p, lambda lo, hi: lo[1] > 7) for p in named("crane_bridge_mesh")]
    rope = named("crane_rope_mesh")
    top = np.array([hook[0], max(p["pos"][:, 1].max() for p in rope), hook[2]], np.float32)
    pack.head["models"]["crane"] = {
        "bridge": {"at": [0, 0, 0], "meshes": part_meshes(pack, src, [moved(p, bridge) for p in body], 256, named=True, tweak=tweak)},
        "trolley": {"at": [round(float(x), 4) for x in trolley - bridge], "meshes": part_meshes(pack, src, [moved(p, trolley) for p in named("crane_trolley_mesh")], 256, named=True, tweak=tweak)},
        "rope": {"at": [round(float(x), 4) for x in top - trolley], "meshes": part_meshes(pack, src, [moved(p, top) for p in rope], 128, named=True, tweak=tweak)},
        "hook": {"at": [round(float(x), 4) for x in hook - trolley], "meshes": part_meshes(pack, src, [moved(p, hook) for p in named("crane_hook_mesh")], 256, named=True, tweak=tweak)},
    }


def sample(img, uv):
    h, w = img.shape[:2]
    x = np.clip((uv[..., 0] % 1) * w, 0, w - 1).astype(int)
    y = np.clip((uv[..., 1] % 1) * h, 0, h - 1).astype(int)
    return img[y, x]


def bake_robot(pack):
    """The arm covers 1% of its atlas, so its paint is read per triangle and split into paint and housings."""
    src = Source("robot-arm", 0)
    atlas = np.asarray(src.image(src.materials[0]["map"]).convert("RGB")).astype(np.float32) / 255
    paint = pack.material(name="paint", rough=0.32, metal=0.1, vc=True)
    dark = pack.material(name="housing", rough=0.45, metal=0.35, vc=True)

    def split(p):
        if p["mat"]["map"] is None:
            return [pack.mesh(flat_colour(p, [0.6, 0.6, 0.6]), dark, True)]
        uv = p["uv"][p["idx"]]
        mid = uv.mean(1, keepdims=True)
        c = sample(atlas, np.concatenate([mid, uv * 0.6 + mid * 0.4], 1))
        h, s, v = hsv_of(c)
        painted = ((h > 150) & (h < 215) & (s > 0.35) & (v > 0.06)).mean(1) >= 0.5
        shade = np.clip(v.mean(1) / 0.22, 0.55, 1.0)
        out = []
        for mask, mat, is_paint in ((painted, paint, True), (~painted, dark, False)):
            if not mask.any():
                continue
            tris = p["idx"][mask]
            col = np.repeat(shade[mask][:, None], 3, 1) if is_paint else to_linear(np.clip(no_teal(c[mask].mean(1)) * 1.6 + 0.05, 0, 1))
            flat = {"pos": p["pos"][tris].reshape(-1, 3), "nor": p["nor"][tris].reshape(-1, 3),
                    "col": np.repeat(col, 3, 0).astype(np.float32), "idx": np.arange(tris.size, dtype=np.uint32).reshape(-1, 3)}
            out.append(pack.mesh(weld(flat), mat, True))
        return out

    base = src.origin("axis_1") * np.array([1, 0, 1], np.float32)
    pedestal = [keep_pieces(p, lambda lo, hi: lo[0] > -0.6 and hi[0] < 0.6 and lo[2] > -1.6 and hi[2] < 0.1 and hi[1] < 0.9)
                for p in src.prims if p["name"] == "body"]
    pedestal = [moved(p, base) for p in pedestal]
    for p in pedestal:
        p["pos"][:, 1] = np.maximum(p["pos"][:, 1], 0)
    model = {"base": {"at": [0, 0, 0], "meshes": sum((split(p) for p in pedestal if len(p["idx"])), [])}}
    joints = {"j1": ("axis_1", ["axis_1"]), "j2": ("axis_2", ["axis_2"]), "j3": ("axis_3", ["axis_3", "axis_4"]),
              "j5": ("axis_5", ["axis_5"]), "j6": ("axis_6", ["axis_6", "gripper"])}
    prev = base
    for key, (node, names) in joints.items():
        at = src.origin(node)
        prims = [moved(p, at) for p in src.prims if p["name"].startswith(tuple(names))]
        model[key] = {"at": [round(float(x), 4) for x in at - prev], "meshes": sum((split(p) for p in prims), [])}
        prev = at
    pack.head["models"]["robot"] = model


def weld(p):
    key = np.concatenate([np.round(p["pos"], 4), np.round(p["nor"], 2), np.round(p["col"], 2)], 1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return {"pos": p["pos"][first], "nor": p["nor"][first], "col": p["col"][first], "idx": inv.reshape(-1, 3).astype(np.uint32)}


def bake_engine(pack):
    src = Source("engine-hoist-stand", 1)
    # Only the engine block itself; the stand's mounting plate sits beyond x = 0.5.
    prims = [keep_pieces(p, lambda lo, hi: lo[0] < 0.5) for p in src.prims if p["name"].startswith("stand_head")]
    single(pack, "engine", src, grounded(prims), 1024, normals=True, tweak=lambda s: {**s, "metal": 0.35, "rough": 0.4})
    low = Source("engine-hoist-stand", 2)
    far = [keep_pieces(p, lambda lo, hi: lo[0] < 0.5) for p in low.prims if p["name"].startswith("stand_head")]
    single(pack, "engineFar", low, grounded(far), 512, tweak=lambda s: {**s, "metal": 0.35, "rough": 0.4})
    rest = [p for p in low.prims if not p["name"].startswith("stand_head")]
    single(pack, "hoist", low, grounded(rest), 512)


def bake_carton(pack):
    src = Source("cardboard-boxes", 1)
    prims = [keep_pieces(p, lambda lo, hi: hi[1] < 0.45) for p in src.prims]
    single(pack, "carton", src, grounded(prims), 512)


def bake_screen(pack):
    """A video wall split into its cabinet, centred on the glass, and the stand below it."""
    src = Source("big-screen", 1)
    glass = next(p for p in src.prims if p["mat"]["name"] == "screen")
    lo, hi = glass["pos"].min(0), glass["pos"].max(0)
    mid = (lo + hi) / 2
    head, stand = [], []
    for p in src.prims:
        if p is glass:
            continue
        name = p["mat"]["name"]
        if name.startswith(("bezel", "cabinet", "screen")):
            head.append(moved(p, mid))
        else:
            stand.append(p)
    pack.head["models"]["screen"] = {
        "head": {"at": [round(float(x), 4) for x in mid], "meshes": part_meshes(pack, src, head, 256)},
        "stand": {"at": [0, 0, 0], "meshes": part_meshes(pack, src, stand, 256)},
    }


def bake_models():
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(unpack, sorted(SOURCES)))
    pack = Pack()
    bake_hall(pack)
    bake_robot(pack)
    bake_engine(pack)
    bake_carton(pack)
    bake_screen(pack)
    for name, (slug, lod, side) in PROPS.items():
        src = Source(slug, lod)
        prims = src.prims if name in ("conveyor", "conveyorEnd", "gantry", "forklift") else grounded(src.prims)
        single(pack, name, src, prims, side)
    pack.save(OUT / "factory.bin")


# ---------------------------------------------------------------- surfaces and light

def bake_floor():
    files = polyhaven_files(FLOOR)
    get = lambda k: Image.open(fetch(files[k]["1k"]["jpg"]["url"], f"{FLOOR}_{k}.jpg")).convert("RGB")
    a = np.asarray(get("Diffuse")).astype(np.float32) / 255
    grey = a.mean(-1, keepdims=True)
    # Lift the scan to a pale, clean, polished slab and soften its stains.
    clean = 0.66 + (grey - grey.mean()) * 0.9 + np.array([0.012, 0.004, -0.01])
    save_jpg(Image.fromarray((np.clip(clean, 0, 1) * 255).astype(np.uint8)), "floor.jpg", 82)
    save_jpg(get("nor_gl").resize((512, 512), Image.LANCZOS), "floor-normal.jpg", 80)
    r = np.asarray(get("Rough").convert("L").resize((512, 512), Image.LANCZOS)).astype(np.float32) / 255
    r = np.clip(0.5 + (r - r.mean()) * 2.2, 0, 1)
    save_jpg(Image.fromarray((r * 255).astype(np.uint8)).convert("RGB"), "floor-rough.jpg", 75)


def bake_light():
    files = polyhaven_files(HDRI)
    hdr = read_rgbe(fetch(files["hdri"]["1k"]["hdr"]["url"], f"{HDRI}_1k.hdr").read_bytes())
    hh, ww, _ = hdr.shape
    small = hdr.reshape(hh // 4, 4, ww // 4, 4, 3).mean(axis=(1, 3))
    lum = small.mean(-1, keepdims=True)
    small = (lum + (small - lum) * 0.4) / lum.mean() * 0.8
    write_rgbe(np.minimum(small, 10.0), OUT / "hall-light.hdr")

    files = polyhaven_files(SKY)
    Image.MAX_IMAGE_PIXELS = None
    sky = Image.open(fetch(files["tonemapped"]["url"], f"{SKY}.jpg")).convert("RGB")
    w, h = sky.size
    band = np.asarray(sky.crop((0, int(h * 0.22), w // 2, int(h * 0.52))).resize((1024, 320), Image.LANCZOS)).astype(np.float32) / 255
    hue, sat, val = hsv_of(band)
    band = rgb_of(np.full_like(hue, 214), sat * 0.7, val)
    band = band * 0.75 + 0.25
    save_jpg(Image.fromarray((np.clip(band, 0, 1) * 255).astype(np.uint8)), "sky.jpg", 80)


def main():
    bake_floor()
    bake_light()
    bake_models()
    total = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"Total assets: {total // 1024} KB")


if __name__ == "__main__":
    main()
