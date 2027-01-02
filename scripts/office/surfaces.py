"""Tiling interior, street and facade textures, saved as WebP."""

import pathlib

import numpy as np
from PIL import Image

import sources

# output name: (site, asset, pixels, quality, tint)
TILES = {
    "terrazzo": ("acg", "Terrazzo013", 1024, 62, (1, 0.99, 0.96)),
    "travertine": ("acg", "Travertine009", 1024, 74, (1.04, 1.02, 0.99)),
    "oak": ("acg", "WoodFloor051", 1024, 70, (1.12, 1.06, 1.0)),
    "walnut": ("acg", "WoodFloor064", 1024, 72, (0.92, 0.94, 1.05)),
    "parquet": ("ph", "herringbone_parquet", 1024, 66, (1.02, 1.0, 1.0)),
    "brick": ("acg", "Bricks090", 1024, 66, (1, 1, 1)),
    "carpet": ("acg", "Carpet012", 448, 50, None),
    "concrete": ("acg", "Concrete034", 512, 82, (1.08, 1.07, 1.04)),
    "pavers": ("ph", "granite_tile_03", 512, 60, (1.9, 1.95, 2.0)),
    "asphalt": ("acg", "Asphalt031", 512, 60, (0.78, 0.8, 0.84)),
    "grass": ("acg", "Grass004", 512, 62, (1.0, 1.02, 0.95)),
}
# The green-tinted glass of the first two is turned towards slate.
FACADES = {"Facade001": (1.08, 0.99, 0.97), "Facade006": (1.13, 0.98, 1.0), "Facade018A": None, "Facade019A": None, "Facade021A": None, "Facade023A": None}


def save(image: Image.Image, path: pathlib.Path, quality: int, alpha: int = 100) -> None:
    image.save(path, quality=quality, alpha_quality=alpha, method=6)
    print(f"{path.name}: {image.size} {path.stat().st_size // 1024} KB")


def build(out: pathlib.Path) -> None:
    for name, (site, asset, size, quality, tint) in TILES.items():
        image = sources.ambientcg(asset, "Color") if site == "acg" else sources.polyhaven_image(asset, "Diffuse")
        pixels = np.asarray(image.convert("RGB").resize((size, size), Image.LANCZOS)).astype(float)
        if tint is None:
            # Neutral weave, coloured at runtime.
            grey = pixels.mean(-1, keepdims=True)
            pixels = np.repeat(np.clip((grey / grey.mean() - 1) * 0.75 + 0.8, 0, 1) * 255, 3, -1)
        else:
            pixels = pixels * np.array(tint)
        save(Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8)), out / f"tile-{name}.webp", quality)
    for asset, tint in FACADES.items():
        color = sources.ambientcg(asset, "Color").convert("RGB").resize((768, 768), Image.LANCZOS)
        if tint:
            color = Image.fromarray(np.clip(np.asarray(color) * np.array(tint), 0, 255).astype(np.uint8))
        save(color, out / f"{asset.lower()}.webp", 66)
        rough, metal = (sources.ambientcg(asset, kind).convert("L").resize((256, 256), Image.LANCZOS) for kind in ("Roughness", "Metalness"))
        save(Image.merge("RGB", (Image.new("L", (256, 256), 255), rough, metal)), out / f"{asset.lower()}-arm.webp", 78)
