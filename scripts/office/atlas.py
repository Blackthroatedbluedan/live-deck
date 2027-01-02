"""Packs every furniture, plant and swatch texture into one colour atlas and one roughness/metalness atlas."""

import json
import pathlib
import random

import numpy as np
from PIL import Image, ImageDraw

import sources

WIDTH, HEIGHT = 4096, 2048
GUTTER = 4

# Flat paints, 8x8 cells in one slot. Names are used by rooms.py.
PAINTS = {
    "white": ("#eceae5", 0.45, 0), "offwhite": ("#d9d5cc", 0.6, 0), "black": ("#1b1d20", 0.45, 0),
    "graphite": ("#33373c", 0.5, 0), "grey": ("#83888d", 0.6, 0), "lightgrey": ("#b9bdc0", 0.55, 0),
    "steel": ("#b4bac0", 0.28, 1), "darksteel": ("#4b5056", 0.38, 1), "chrome": ("#dfe3e6", 0.12, 1),
    "brass": ("#c9a25b", 0.28, 1), "aluminium": ("#c9ccce", 0.4, 1), "duct": ("#a4abb0", 0.42, 1),
    "navy": ("#24364f", 0.8, 0), "blue": ("#2f5f93", 0.8, 0), "teal": ("#2f7f7c", 0.8, 0),
    "sage": ("#7d9277", 0.85, 0), "forest": ("#33523f", 0.85, 0), "terracotta": ("#b9694a", 0.8, 0),
    "ochre": ("#c9a056", 0.8, 0), "rust": ("#9a4a2c", 0.8, 0), "plum": ("#6b5566", 0.8, 0),
    "blush": ("#d3a796", 0.85, 0), "cream": ("#e7dcc6", 0.8, 0), "sand": ("#c3ae8c", 0.85, 0),
    "soil": ("#3a2c22", 0.95, 0), "rubber": ("#232527", 0.85, 0), "paper": ("#f2f0ea", 0.9, 0),
    "glow": ("#ffe9c6", 0.9, 0), "glowcool": ("#eef4ff", 0.9, 0), "red": ("#b23a34", 0.6, 0),
    "paintblue": ("#3a6ea5", 0.3, 0), "paintred": ("#9c2f2b", 0.25, 0), "paintsilver": ("#b5bbc0", 0.25, 0.6),
    "paintwhite": ("#e6e8e8", 0.22, 0), "paintblack": ("#1c1f23", 0.18, 0), "paintyellow": ("#dba52c", 0.3, 0),
    "carglass": ("#1d2831", 0.06, 0.4), "figure": ("#d8d4cc", 0.8, 0), "beam": ("#d5d8da", 0.5, 0),
    "concrete": ("#aaa8a3", 0.85, 0), "slate": ("#4a545e", 0.7, 0), "mint": ("#a9c9b6", 0.8, 0),
}

# slot, source model, diffuse key, arm/rough key, alpha key, size
MODEL_SLOTS = [
    ("mid_century_lounge_chair", 0, 512), ("modern_arm_chair_01", 1, 512), ("modern_arm_chair_01", 0, 256),
    ("coffee_table_round_01", 0, 256), ("modern_coffee_table_01", 0, 256), ("modern_coffee_table_02", 0, 256),
    ("modern_coffee_table_02", 1, 256), ("side_table_01", 0, 256), ("metal_stool_02", 0, 256), ("Ottoman_01", 0, 256),
    ("throw_pillows_01", 0, 256), ("outdoor_table_chair_set_01", 0, 512), ("outdoor_table_chair_set_01", 1, 256),
    ("steel_frame_shelves_03", 0, 512), ("steel_frame_shelves_03", 1, 256), ("wooden_display_shelves_01", 0, 512),
    ("modern_wooden_cabinet", 0, 512), ("book_encyclopedia_set_01", 0, 512), ("book_encyclopedia_set_01", 1, 256),
    ("ceramic_vase_01", 0, 256), ("wall_clock", 0, 256), ("binder_notebook", 0, 256), ("desk_lamp_arm_01", 0, 256),
    ("potted_plant_02", 0, 256), ("potted_plant_02", 1, 512), ("potted_plant_04", 0, 512),
    ("pachira_aquatica_01", 0, 256), ("pachira_aquatica_01", 1, 512), ("calathea_orbifolia_01", 0, 512),
    ("fern_02", 0, 512), ("shrub_04", 0, 512), ("planter_box_02", 0, 256), ("industrial_microscope", 0, 512),
    ("tool_cart", 0, 512), ("CoffeeCart_01", 0, 512), ("CoffeeCart_01", 1, 512), ("exterior_aircon_unit", 0, 512),
]
ALPHA_KEYS = {
    ("potted_plant_02", 1): "leaves_alpha", ("pachira_aquatica_01", 1): "leaves_alpha",
    ("calathea_orbifolia_01", 0): "Alpha", ("fern_02", 0): "Alpha", ("shrub_04", 0): "Alpha",
}
# Tiling surfaces used on modelled furniture. One slot covers 1 m.
SWATCHES = [
    ("oak", "oak_veneer_01", 512, (1.0, 0.94, 0.86)), ("walnut", "american_walnut_veneer", 512, (1.12, 0.78, 0.56)),
    ("boucle", "poly_wool_herringbone", 512, (1.85, 1.76, 1.62)), ("felt", "poly_wool_herringbone", 512, (0.5, 0.82, 1.05)),
    ("leather", "brown_leather", 256, (1.0, 0.9, 0.8)), ("cast", "brushed_concrete", 256, (1.25, 1.24, 1.2)),
]


def hex_rgb(value: str) -> tuple[int, int, int]:
    return tuple(int(value[i:i + 2], 16) for i in (1, 3, 5))


def tinted(image: Image.Image, tint: tuple[float, float, float]) -> Image.Image:
    return Image.fromarray(np.clip(np.asarray(image.convert("RGB")) * np.array(tint), 0, 255).astype(np.uint8))


def screen_image(kind: int) -> Image.Image:
    """Invented monitor content: editor, dashboard, drawing canvas, table."""
    rng = random.Random(40 + kind)
    image = Image.new("RGB", (1024, 576), ["#10161f", "#0e1b2c", "#f4f5f7", "#fbfbfa"][kind])
    draw = ImageDraw.Draw(image)
    accents = ["#2962ff", "#00bfa5", "#ffb300", "#ff5252", "#8e9bb0"]
    if kind == 0:
        draw.rectangle((0, 0, 170, 576), fill="#0b1018")
        for row in range(22):
            draw.rectangle((20, 22 + row * 25, 20 + rng.randint(50, 120), 30 + row * 25), fill="#33415a")
            x = 200 + rng.randint(0, 3) * 28
            for _ in range(rng.randint(1, 5)):
                width = rng.randint(28, 130)
                draw.rectangle((x, 22 + row * 25, x + width, 31 + row * 25), fill=rng.choice(accents))
                x += width + 14
    elif kind == 1:
        for col in range(3):
            draw.rounded_rectangle((24 + col * 330, 24, 334 + col * 330, 130), 10, fill="#16283f")
            draw.rectangle((44 + col * 330, 50, 150 + col * 330, 62), fill="#5b6f8c")
            draw.rectangle((44 + col * 330, 80, 190 + col * 330, 106), fill=accents[col])
        draw.rounded_rectangle((24, 150, 640, 552), 10, fill="#16283f")
        for bar in range(11):
            top = 500 - rng.randint(60, 290)
            draw.rectangle((58 + bar * 52, top, 92 + bar * 52, 520), fill=accents[bar % 2])
        draw.rounded_rectangle((660, 150, 1000, 552), 10, fill="#16283f")
        points = [(690 + i * 28, 470 - i * 14 - rng.randint(0, 90)) for i in range(11)]
        draw.line(points, fill=accents[2], width=9, joint="curve")
    elif kind == 2:
        draw.rectangle((0, 0, 1024, 44), fill="#2b2f36")
        draw.rectangle((0, 44, 130, 576), fill="#e3e6ea")
        for i in range(3):
            draw.rounded_rectangle((180 + i * 280, 100, 420 + i * 280, 500), 18, fill="#ffffff", outline="#c5ccd6", width=3)
            draw.rounded_rectangle((200 + i * 280, 120, 400 + i * 280, 260), 12, fill=accents[i])
            for line in range(5):
                draw.rectangle((200 + i * 280, 290 + line * 32, 330 + i * 280 + rng.randint(0, 60), 302 + line * 32), fill="#aab3c0")
    else:
        draw.rectangle((0, 0, 1024, 40), fill="#1d7a5f")
        for row in range(17):
            for col in range(8):
                x, y = 20 + col * 125, 62 + row * 30
                draw.rectangle((x, y, x + rng.randint(40, 100), y + 10), fill="#6b7686" if col else "#2b3442")
            draw.line((0, 82 + row * 30, 1024, 82 + row * 30), fill="#dfe3e8", width=2)
    return image


def load_map(slug: str, folder: pathlib.Path, gltf: dict, index: int | None) -> Image.Image | None:
    if index is None:
        return None
    return Image.open(folder / gltf["images"][gltf["textures"][index]["source"]]["uri"]).convert("RGB")


def build(out: pathlib.Path) -> None:
    jobs = []
    for slug, material, size in MODEL_SLOTS:
        path = sources.polyhaven_model(slug)
        gltf = json.loads(path.read_text())
        pbr = gltf["materials"][material]["pbrMetallicRoughness"]
        color = load_map(slug, path.parent, gltf, pbr["baseColorTexture"]["index"])
        arm = load_map(slug, path.parent, gltf, pbr.get("metallicRoughnessTexture", {}).get("index"))
        alpha = None
        if key := ALPHA_KEYS.get((slug, material)):
            formats = sources.polyhaven_files(slug)[key]["1k"]
            alpha = sources.polyhaven_image(slug, key, fmt="png" if "png" in formats else "jpg").convert("L")
        jobs.append((f"{slug}:{material}", color, arm, alpha, (size, size)))
    for name, slug, size, tint in SWATCHES:
        color = tinted(sources.polyhaven_image(slug, "Diffuse"), tint)
        jobs.append((name, color, sources.polyhaven_image(slug, "arm").convert("RGB"), None, (size, size)))
    for kind in range(4):
        jobs.append((f"screen{kind}", screen_image(kind), None, None, (512, 288)))
    jobs.append(("paints", None, None, None, (256, 256)))

    color_atlas = Image.new("RGBA", (WIDTH, HEIGHT), (128, 128, 128, 255))
    arm_atlas = Image.new("RGB", (WIDTH, HEIGHT), (255, 200, 0))
    slots: dict[str, list[float]] = {}
    free = [(0, y, WIDTH, 512) for y in range(0, HEIGHT, 512)]
    jobs.sort(key=lambda job: (-job[4][1], -job[4][0]))
    for name, color, arm, alpha, (w, h) in jobs:
        # Guillotine: first free strip that fits, keep the remainder to the right and below.
        slot = next(i for i, (_, _, fw, fh) in enumerate(free) if fw >= w and fh >= h)
        x, y, fw, fh = free.pop(slot)
        if fh > h:
            free.insert(0, (x, y + h, w, fh - h))
        if fw > w:
            free.append((x + w, y, fw - w, fh))
        inner = (w - 2 * GUTTER, h - 2 * GUTTER)
        if name == "paints":
            color = Image.new("RGB", (256, 256))
            arm = Image.new("RGB", (256, 256))
            for i, (paint, rough, metal) in enumerate(PAINTS.values()):
                box = (i % 8 * 32, i // 8 * 32, i % 8 * 32 + 32, i // 8 * 32 + 32)
                color.paste(hex_rgb(paint), box)
                arm.paste((255, round(rough * 255), round(metal * 255)), box)
            color_atlas.paste(color, (x, y))
            arm_atlas.paste(arm, (x, y))
            for i, paint in enumerate(PAINTS):
                cx, cy = (x + i % 8 * 32 + 16) / WIDTH, (y + i // 8 * 32 + 16) / HEIGHT
                slots[paint] = [cx - 0.0008, cy - 0.0016, cx + 0.0008, cy + 0.0016]
            continue
        rgba = color.resize(inner, Image.LANCZOS).convert("RGBA")
        if alpha is not None:
            rgba.putalpha(alpha.resize(inner, Image.LANCZOS))
        padded = np.pad(np.asarray(rgba), ((GUTTER, GUTTER), (GUTTER, GUTTER), (0, 0)), mode="edge")
        color_atlas.paste(Image.fromarray(padded), (x, y))
        if arm is not None:
            channels = np.asarray(arm.resize(inner, Image.LANCZOS)).copy()
            arm_atlas.paste(Image.fromarray(np.pad(channels, ((GUTTER, GUTTER), (GUTTER, GUTTER), (0, 0)), mode="edge")), (x, y))
        elif name.startswith("screen"):
            arm_atlas.paste((255, 60, 0), (x, y, x + w, y + h))
        slots[name] = [(x + GUTTER) / WIDTH, (y + GUTTER) / HEIGHT, (x + w - GUTTER) / WIDTH, (y + h - GUTTER) / HEIGHT]

    color_atlas.save(out / "atlas-color.png")
    arm_atlas.resize((WIDTH // 2, HEIGHT // 2), Image.LANCZOS).save(out / "atlas-arm.png")
    (out / "atlas.json").write_text(json.dumps(slots, indent=1))
    print("atlas", len(slots), "slots, free:", free)
