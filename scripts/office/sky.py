"""Turns the Poly Haven sky so its sun sits where the tower's sun is, and writes the three versions the bake needs."""

import math
import pathlib

import numpy as np
from PIL import Image

import sources

SKY = "kloofendal_48d_partly_cloudy_puresky"
# three.js direction towards the sun (x right, y up, z towards the viewer).
SUN = (-0.52, 0.64, 0.56)
BAND_TOP = 52.0


def read_rgbe(path: pathlib.Path) -> np.ndarray:
    data = path.read_bytes()
    header, rest = data.split(b"\n\n", 1)
    size, rest = rest.split(b"\n", 1)
    _, height, _, width = size.split()
    height, width = int(height), int(width)
    out = np.empty((height, width, 4), np.uint8)
    p = 0
    for y in range(height):
        p += 4
        for c in range(4):
            x = 0
            while x < width:
                n = rest[p]
                if n > 128:
                    out[y, x:x + n - 128, c] = rest[p + 1]
                    x += n - 128
                    p += 2
                else:
                    out[y, x:x + n, c] = np.frombuffer(rest, np.uint8, n, p + 1)
                    x += n
                    p += n + 1
    return out[..., :3] * np.exp2(out[..., 3:].astype(float) - 136)


def write_rgbe(image: np.ndarray, path: pathlib.Path) -> None:
    peak = image.max(-1)
    mantissa, exponent = np.frexp(np.maximum(peak, 1e-9))
    rgbe = np.concatenate([image * (mantissa / np.maximum(peak, 1e-9) * 256)[..., None], (exponent + 128)[..., None]], -1)
    height, width, _ = image.shape
    path.write_bytes(f"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {height} +X {width}\n".encode() + np.clip(rgbe, 0, 255).astype(np.uint8).tobytes())


def build(out: pathlib.Path) -> None:
    hdr = read_rgbe(sources.polyhaven_hdri(SKY, "1k"))
    height, width, _ = hdr.shape
    sun_row, sun_col = np.unravel_index(hdr.sum(-1).argmax(), (height, width))
    target = (math.atan2(SUN[2], SUN[0]) / (2 * math.pi) + 0.5) * width
    shift = round(target - sun_col)
    print(f"sky: sun at column {sun_col}, row {sun_row}; turned by {shift}")
    turned = np.roll(hdr, shift, 1)
    small = np.minimum(turned, 5.0).reshape(height // 4, 4, width // 4, 4, 3).mean((1, 3))
    write_rgbe(small, out / "sky-bake.hdr")
    print("sky mean radiance, upper half", small[: height // 8].mean((0, 1)).round(3))

    jpg = sources.cached(sources.CACHE / f"{SKY}-tonemapped.jpg", sources.polyhaven_files(SKY)["tonemapped"]["url"])
    Image.MAX_IMAGE_PIXELS = None
    photo = Image.open(jpg).convert("RGB")
    full = photo.width
    band = photo.crop((0, round(photo.height * (0.5 - BAND_TOP / 180)), full, photo.height // 2))
    pixels = np.roll(np.asarray(band), round(shift / width * full), 1)
    Image.fromarray(pixels).resize((4096, 590), Image.LANCZOS).save(out / "sky-band.png")
