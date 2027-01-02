"""Tiling interior, street and facade textures, saved as WebP."""

import pathlib

import numpy as np
from PIL import Image

import sources

# output name: (site, asset, pixels, quality, tint)
TILES = {
    "terrazzo": ("acg", "Terrazzo013", 1024, 72, (1, 0.99, 0.96)),
    "travertine": ("acg", "Travertine009", 1024, 74, (1.04, 1.02, 0.99)),
    "oak": ("acg", "WoodFloor051", 1024, 76, (1.12, 1.06, 1.0)),
    "walnut": ("acg", "WoodFloor064", 1024, 72, (0.92, 0.94, 1.05)),
    "parquet": ("ph", "herringbone_parquet", 1024, 74, (1.02, 1.0, 1.0)),
    "brick": ("acg", "Bricks090", 1024, 74, (1, 1, 1)),
    "carpet": ("acg", "Carpet012", 512, 78, None),
    "concrete": ("acg", "Concrete034", 512, 82, (1.08, 1.07, 1.04)),
    "pavers": ("ph", "granite_tile_03", 768, 74, (1.9, 1.95, 2.0)),
    "asphalt": ("acg", "Asphalt031", 512, 78, (0.78, 0.8, 0.84)),
    "grass": ("acg", "Grass004", 768, 72, (1.0, 1.02, 0.95)),
}
FACADES = ["Facade001", "Facade006", "Facade018A", "Facade019A", "Facade021A", "Facade023A"]


def save(image: Image.Image, path: pathlib.Path, quality: int) -> None:
    image.save(path, quality=quality, method=6)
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
    for asset in FACADES:
        color = sources.ambientcg(asset, "Color").convert("RGB")
        save(color, out / f"{asset.lower()}.webp", 74)
        rough, metal = (sources.ambientcg(asset, kind).convert("L").resize((512, 512), Image.LANCZOS) for kind in ("Roughness", "Metalness"))
        save(Image.merge("RGB", (Image.new("L", (512, 512), 255), rough, metal)), out / f"{asset.lower()}-arm.webp", 78)
