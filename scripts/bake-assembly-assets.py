#!/usr/bin/env python3
"""Download CC0 sources for the assembly world into worlds/assembly/assets/.

Needs: pip install pillow numpy
Run:   python3 scripts/bake-assembly-assets.py
Licences are listed in worlds/assembly/ASSETS.md.
"""
import io
import json
import pathlib
import tempfile
import urllib.request
import zipfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "worlds" / "assembly" / "assets"
MODELS = OUT / "models"
CACHE = pathlib.Path(tempfile.gettempdir()) / "live-deck-assembly-sources"
OUT.mkdir(parents=True, exist_ok=True)
MODELS.mkdir(parents=True, exist_ok=True)
CACHE.mkdir(parents=True, exist_ok=True)

FACTORY_KIT_ID = "6173736574732f666163746f72792d6b6974"
WAREHOUSE_HDRI = "empty_warehouse_01"

GLB_PICK = {
    "conveyor-long-stripe.glb": "conveyor-long.glb",
    "conveyor-long-part-middle.glb": "conveyor-mid.glb",
    "conveyor-long-part-end.glb": "conveyor-end.glb",
    "robot-arm-a.glb": "robot-arm-a.glb",
    "robot-arm-b.glb": "robot-arm-b.glb",
    "machine.glb": "machine.glb",
    "machine-bed.glb": "machine-bed.glb",
    "machine-window-bar.glb": "display-frame.glb",
    "crane.glb": "crane.glb",
    "box-small.glb": "box-small.glb",
    "box-wide.glb": "box-wide.glb",
    "structure-high.glb": "structure-high.glb",
    "structure-wall.glb": "structure-wall.glb",
    "structure-window-wide.glb": "structure-window-wide.glb",
    "structure-yellow-tall.glb": "structure-truss.glb",
    "catwalk-straight.glb": "catwalk.glb",
}


def fetch(url, name, *, referer=None):
    path = CACHE / name
    if not path.exists():
        headers = {"User-Agent": "live-deck-asset-bake/1.0"}
        if referer:
            headers["Referer"] = referer
        req = urllib.request.Request(url, headers=headers)
        path.write_bytes(urllib.request.urlopen(req, timeout=180).read())
    return path


def save_jpg(img, name, quality=78):
    img.save(OUT / name, quality=quality, optimize=True, progressive=True)
    print(f"{name}: {img.size} {(OUT / name).stat().st_size // 1024} KB")


def polyhaven_files(slug):
    return json.loads(fetch(f"https://api.polyhaven.com/files/{slug}", f"{slug}.json").read_text())


def ambientcg_color(asset):
    path = fetch(f"https://ambientcg.com/get?file={asset}_1K-JPG.zip", f"{asset}.zip")
    with zipfile.ZipFile(path) as z:
        return Image.open(io.BytesIO(z.read(f"{asset}_1K-JPG_Color.jpg"))).convert("RGB")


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


def bake_surfaces():
    concrete = ambientcg_color("Concrete032")
    save_jpg(concrete.resize((1024, 1024), Image.LANCZOS), "floor-concrete.jpg", 76)
    metal = ambientcg_color("Metal041A")
    save_jpg(metal.resize((512, 512), Image.LANCZOS), "metal-panel.jpg", 74)
    lane = Image.new("RGB", (512, 512), (210, 208, 203))
    dr = ImageDraw.Draw(lane)
    dr.rectangle([0, 0, 511, 511], fill=(198, 200, 204))
    dr.rectangle([220, 0, 292, 511], fill=(255, 204, 0))
    save_jpg(lane, "floor-lane.jpg", 82)


def bake_hdri():
    files = polyhaven_files(WAREHOUSE_HDRI)
    raw = fetch(files["hdri"]["1k"]["hdr"]["url"], f"{WAREHOUSE_HDRI}_1k.hdr").read_bytes()
    hdr = read_rgbe(raw)
    hh, ww, _ = hdr.shape
    small = hdr.reshape(hh // 4, 4, ww // 4, 4, 3).mean(axis=(1, 3))
    write_rgbe(np.minimum(small, 8.0), OUT / "warehouse-light.hdr")
    tonemap = fetch(files["tonemapped"]["url"], f"{WAREHOUSE_HDRI}.jpg")
    src = Image.open(tonemap).convert("RGB")
    w, h = src.size
    band = src.crop((0, h // 5, w, h // 2)).resize((4096, 640), Image.LANCZOS)
    save_jpg(band.filter(ImageFilter.SHARPEN), "clerestory-band.jpg", 78)


def bake_kenney_models():
    meta = json.loads(
        fetch(
            f"https://kenney.nl/download-link/{FACTORY_KIT_ID}",
            "factory-link.json",
            referer="https://kenney.nl/assets/factory-kit",
        ).read_text()
    )
    zip_path = fetch(meta["url"], "kenney_factory-kit.zip")
    prefix = "Models/GLB format/"
    with zipfile.ZipFile(zip_path) as z:
        for src_name, out_name in GLB_PICK.items():
            member = prefix + src_name
            data = z.read(member)
            dest = MODELS / out_name
            dest.write_bytes(data)
            print(f"models/{out_name}: {len(data) // 1024} KB")


def main():
    bake_surfaces()
    bake_hdri()
    bake_kenney_models()
    total = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"Total assets: {total // 1024} KB")


if __name__ == "__main__":
    main()