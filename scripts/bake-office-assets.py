#!/usr/bin/env python3
"""Download the CC0 sources for the office world, model and light every floor, and pack worlds/office/assets/.

Needs: pip install pillow numpy scipy, Blender on PATH, and `npm ci` for meshoptimizer.
Run:   python3 scripts/bake-office-assets.py [step ...]   (default: every step)
Steps: textures, foliage, rooms, street, pack
Sources and licences are listed in worlds/office/ASSETS.md. Baking light for all floors is slow on a CPU.
"""
import json
import pathlib
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "office"))

from PIL import Image  # noqa: E402

import atlas  # noqa: E402
import quantise  # noqa: E402
import sky  # noqa: E402
import sources  # noqa: E402
import surfaces  # noqa: E402

ROOMS = ["lobby", "openplan", "boardroom", "studio", "lab", "lounge", "library", "ops", "roof"]
PROPS = ["car", "suv", "bus", "lamp", "bench", "walker", "stander"]
OUT = HERE.parent / "worlds" / "office" / "assets"
WORK = pathlib.Path("/tmp/live-deck-office-work")


def blender(script, *args):
    subprocess.run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", str(HERE / "office" / script), "--", str(WORK), *args], check=True)


def textures():
    atlas.build(WORK)
    sky.build(WORK)
    surfaces.build(OUT)
    surfaces.save(Image.open(WORK / "atlas-color.png"), OUT / "atlas-color.webp", 74)
    surfaces.save(Image.open(WORK / "atlas-arm.png"), OUT / "atlas-arm.webp", 62)
    surfaces.save(Image.open(WORK / "sky-band.png"), OUT / "sky-band.webp", 76)
    (OUT / "sky-light.hdr").write_bytes((WORK / "sky-bake.hdr").read_bytes())


def foliage():
    sources.polyhaven_model("tree_small_02")
    blender("foliage.py")
    sheet = Image.new("RGBA", (1024, 1024))
    for k in range(4):
        sheet.paste(Image.open(WORK / f"spray{k}.png"), (k % 2 * 512, k // 2 * 512))
    surfaces.save(sheet.resize((768, 768), Image.LANCZOS), OUT / "sprays.webp", 58, alpha=50)


def rooms():
    for name in ROOMS:
        blender("rooms.py", name)


def street():
    blender("street.py")


def pack():
    meshes = {"rooms": {name: quantise.room(WORK, OUT, name) for name in ROOMS}, "street": {name: quantise.prop(WORK, name) for name in PROPS}}
    (WORK / "meshes.json").write_text(json.dumps(meshes))
    subprocess.run(["node", str(HERE / "office" / "pack.mjs"), str(WORK), str(OUT / "meshes.bin")], check=True)


STEPS = {"textures": textures, "foliage": foliage, "rooms": rooms, "street": street, "pack": pack}


if __name__ == "__main__":
    WORK.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    for step in sys.argv[1:] or STEPS:
        STEPS[step]()
