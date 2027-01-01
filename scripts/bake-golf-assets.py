#!/usr/bin/env python3
"""Download the CC0 sources for the golf world and bake them into worlds/golf/assets/.

Needs: pip install pillow numpy. Blender on PATH is needed for the boulder mesh only.
Run:   python3 scripts/bake-golf-assets.py
Sources and licences are listed in worlds/golf/ASSETS.md.
"""
import io
import json
import math
import pathlib
import random
import shutil
import subprocess
import tempfile
import urllib.request
import zipfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

Image.MAX_IMAGE_PIXELS = None
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "worlds" / "golf" / "assets"
CACHE = pathlib.Path(tempfile.gettempdir()) / "live-deck-golf-sources"
OUT.mkdir(parents=True, exist_ok=True)
CACHE.mkdir(parents=True, exist_ok=True)

SKY = "kloofendal_48d_partly_cloudy_puresky"


def fetch(url, name):
    path = CACHE / name
    if not path.exists():
        req = urllib.request.Request(url, headers={"User-Agent": "live-deck-asset-bake/1.0"})
        path.write_bytes(urllib.request.urlopen(req, timeout=180).read())
    return path


def polyhaven_files(slug):
    return json.loads(fetch(f"https://api.polyhaven.com/files/{slug}", f"{slug}.json").read_text())


def polyhaven_map(slug, key, res="1k"):
    url = polyhaven_files(slug)[key][res]["jpg"]["url"]
    return Image.open(fetch(url, f"{slug}_{key}_{res}.jpg")).convert("RGB")


def ambientcg_color(asset):
    path = fetch(f"https://ambientcg.com/get?file={asset}_1K-JPG.zip", f"{asset}.zip")
    with zipfile.ZipFile(path) as z:
        return Image.open(io.BytesIO(z.read(f"{asset}_1K-JPG_Color.jpg"))).convert("RGB")


def save_jpg(img, name, quality=80):
    img.save(OUT / name, quality=quality, optimize=True, progressive=True)
    print(f"{name}: {img.size} {(OUT / name).stat().st_size // 1024} KB")


def flatten_low_frequency(img, strength=0.85):
    """Remove large light/dark patches so the tile does not show as a grid from the air."""
    a = np.asarray(img).astype(np.float32)
    h, w, _ = a.shape
    tiled = Image.fromarray(np.tile(a, (3, 3, 1)).astype(np.uint8))
    low = np.asarray(tiled.filter(ImageFilter.GaussianBlur(w / 10))).astype(np.float32)[h : 2 * h, w : 2 * w]
    mean = a.mean(axis=(0, 1))
    return Image.fromarray(np.clip(a * (1 + strength * (mean / np.maximum(low, 1) - 1)), 0, 255).astype(np.uint8))


def bake_surfaces():
    save_jpg(flatten_low_frequency(ambientcg_color("Grass005")), "turf-short.jpg", 78)
    save_jpg(flatten_low_frequency(ambientcg_color("Grass001")), "turf-rough.jpg", 74)
    save_jpg(polyhaven_map("coast_sand_01", "Diffuse").resize((512, 512), Image.LANCZOS), "sand.jpg")
    save_jpg(polyhaven_map("dark_rock_02", "Diffuse"), "rock-dark.jpg", 78)
    save_jpg(polyhaven_map("dark_rock_02", "nor_gl"), "rock-dark-normal.jpg", 82)
    save_jpg(polyhaven_map("rock_face_03", "Diffuse").resize((768, 768), Image.LANCZOS), "rock-ochre.jpg", 78)
    save_jpg(polyhaven_map("pine_tree_01", "bark_diff").resize((256, 256), Image.LANCZOS), "bark.jpg")


def bake_sky():
    files = polyhaven_files(SKY)
    src = Image.open(fetch(files["tonemapped"]["url"], f"{SKY}.jpg")).convert("RGB")
    w, h = src.size
    band = src.crop((0, h // 4, w, h // 2)).resize((6144, 768), Image.LANCZOS)
    save_jpg(band, "sky-band.jpg", 80)

    raw = fetch(files["hdri"]["1k"]["hdr"]["url"], f"{SKY}_1k.hdr").read_bytes()
    hdr = read_rgbe(raw)
    hh, ww, _ = hdr.shape
    small = hdr.reshape(hh // 4, 4, ww // 4, 4, 3).mean(axis=(1, 3))
    write_rgbe(np.minimum(small, 6.0), OUT / "sky-light.hdr")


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


def bake_foliage():
    """Dense cypress spray card composited from the CC0 fir twig atlas."""
    diff = polyhaven_map("fir_tree_01", "twig_diff")
    alpha = polyhaven_map("fir_tree_01", "twig_alpha").convert("L")
    atlas = diff.copy()
    atlas.putalpha(alpha)
    twigs = [atlas.crop(b) for b in [(195, 40, 430, 325), (665, 30, 965, 385), (310, 405, 665, 795), (650, 455, 985, 850)]]
    rng = random.Random(7)
    size = 1024
    card = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    count = 58
    for i in range(count):
        t = i / count
        r = (1 - t) * size * 0.34 + rng.uniform(-30, 30)
        a = rng.uniform(0, math.tau)
        cx = size / 2 + math.cos(a) * r
        cy = size / 2 + math.sin(a) * r * 0.72
        twig = rng.choice(twigs)
        s = rng.uniform(0.6, 0.95)
        twig = twig.resize((int(twig.width * s), int(twig.height * s)), Image.LANCZOS)
        angle = math.degrees(math.atan2(-(cy - size / 2), cx - size / 2)) - 90 + rng.uniform(-35, 35)
        twig = twig.rotate(angle, expand=True, resample=Image.BICUBIC)
        shade = 0.7 + 0.5 * t + rng.uniform(-0.08, 0.08)
        rgb = np.asarray(twig).astype(np.float32)
        rgb[..., :3] = np.clip(rgb[..., :3] * shade, 0, 255)
        twig = Image.fromarray(rgb.astype(np.uint8), "RGBA")
        card.alpha_composite(twig, (max(0, int(cx - twig.width / 2)), max(0, int(cy - twig.height / 2))))
    save_cutout(card.resize((512, 512), Image.LANCZOS), "cypress-spray.png")


def bake_blades():
    """Fescue tuft card, drawn here (original artwork)."""
    rng = random.Random(3)
    size = 1024
    card = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    for i in range(190):
        x0 = size / 2 + rng.gauss(0, size * 0.17)
        height = size * rng.uniform(0.45, 0.94)
        lean = rng.gauss(0, 0.26) + (x0 / size - 0.5) * 0.7
        width = rng.uniform(5, 9)
        base = np.array([62, 96, 34]) * rng.uniform(0.75, 1.1)
        tip = np.array([158, 172, 84]) * rng.uniform(0.85, 1.12)
        prev = None
        for k in range(15):
            t = k / 14
            x = x0 + lean * height * t**1.8
            y = size - height * t
            w = width * (1 - t) ** 0.7
            if prev:
                px, py, pw = prev
                c = tuple(int(v) for v in np.clip(base + (tip - base) * t, 0, 255))
                d.polygon([(px - pw, py), (px + pw, py), (x + w, y), (x - w, y)], fill=c + (255,))
            prev = (x, y, w)
    save_cutout(card.resize((256, 256), Image.LANCZOS), "fescue.png")


def blur_channel(channel, radius):
    img = Image.fromarray(np.clip(channel, 0, 255).astype(np.uint8), "L")
    return np.asarray(img.filter(ImageFilter.GaussianBlur(radius))).astype(np.float32)


def save_cutout(img, name):
    """Bleed edge colour into transparent texels so mipmaps do not pick up a dark fringe."""
    a = np.asarray(img).astype(np.float32)
    alpha = a[..., 3:] / 255
    rgb, weight = a[..., :3] * alpha, alpha.copy()
    for radius in (2, 6, 18, 60):
        br = np.stack([blur_channel(rgb[..., c], radius) for c in range(3)], -1)
        bw = blur_channel(weight[..., 0] * 255, radius)[..., None] / 255
        empty = weight < 0.5
        fill = br / np.maximum(bw, 1e-4)
        ok = empty & (bw > 0.02)
        rgb = np.where(ok, fill, rgb)
        weight = np.where(ok, 1.0, weight)
    solid = np.where(weight > 0.01, rgb / np.maximum(weight, 1e-3), np.array([60, 84, 40]))
    out = np.concatenate([np.clip(solid, 0, 255), a[..., 3:]], -1).astype(np.uint8)
    Image.fromarray(out, "RGBA").save(OUT / name, optimize=True)
    print(f"{name}: {img.size} {(OUT / name).stat().st_size // 1024} KB")


def bake_boulder():
    files = polyhaven_files("boulder_01")["gltf"]["1k"]["gltf"]
    folder = CACHE / "boulder_01"
    (folder / "textures").mkdir(parents=True, exist_ok=True)
    fetch(files["url"], "boulder_01/boulder_01.gltf")
    for rel, meta in files["include"].items():
        fetch(meta["url"], f"boulder_01/{rel}")
    if not shutil.which("blender"):
        print("blender not found: kept the existing boulder.bin")
        return
    subprocess.run(
        ["blender", "-b", "--factory-startup", "-P", str(ROOT / "scripts" / "bake-golf-boulder.py"), "--",
         str(folder / "boulder_01.gltf"), str(OUT / "boulder.bin")],
        check=True, stdout=subprocess.DEVNULL,
    )
    print(f"boulder.bin: {(OUT / 'boulder.bin').stat().st_size // 1024} KB")


if __name__ == "__main__":
    bake_surfaces()
    bake_sky()
    bake_foliage()
    bake_blades()
    bake_boulder()
