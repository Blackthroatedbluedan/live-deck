"""Downloads and caches the CC0 sources used by the office world."""

import io
import json
import pathlib
import urllib.request
import zipfile

from PIL import Image

CACHE = pathlib.Path("/tmp/live-deck-office-sources")
AGENT = {"User-Agent": "live-deck-asset-bake/1.0"}


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=240) as response:
        return response.read()


def cached(path: pathlib.Path, url: str) -> pathlib.Path:
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(fetch(url))
    return path


def polyhaven_files(slug: str) -> dict:
    return json.loads(cached(CACHE / f"{slug}.json", f"https://api.polyhaven.com/files/{slug}").read_text())


def polyhaven_model(slug: str) -> pathlib.Path:
    """Downloads the 1k glTF with its textures and returns the .gltf path."""
    entry = polyhaven_files(slug)["gltf"]["1k"]["gltf"]
    folder = CACHE / slug
    for relative, item in entry["include"].items():
        cached(folder / relative, item["url"])
    return cached(folder / f"{slug}.gltf", entry["url"])


def polyhaven_image(slug: str, kind: str, size: str = "1k", fmt: str = "jpg") -> Image.Image:
    entry = polyhaven_files(slug)[kind][size][fmt]
    return Image.open(cached(CACHE / f"{slug}-{kind}-{size}.{fmt}", entry["url"]))


def polyhaven_hdri(slug: str, size: str) -> pathlib.Path:
    return cached(CACHE / f"{slug}-{size}.hdr", polyhaven_files(slug)["hdri"][size]["hdr"]["url"])


def ambientcg(asset: str, kind: str) -> Image.Image:
    archive = cached(CACHE / f"{asset}.zip", f"https://ambientcg.com/get?file={asset}_1K-JPG.zip")
    with zipfile.ZipFile(archive) as bundle:
        return Image.open(io.BytesIO(bundle.read(f"{asset}_1K-JPG_{kind}.jpg")))
