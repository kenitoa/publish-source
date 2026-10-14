"""Prepare runtime WebP copies; preserve every authored PNG and frame coordinate."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets/imagegen/v1"
OUTPUT = ROOT / "public/game-assets"


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def prepare(asset: dict, quality: int) -> dict:
    asset_id = asset["id"]
    if not re.fullmatch(r"[A-Za-z0-9_]+", asset_id):
        raise ValueError(f"Unsafe asset ID: {asset_id}")
    source = (SOURCE / asset["path"]).resolve()
    source.relative_to(SOURCE.resolve())
    target = OUTPUT / f"{asset_id}.webp"
    target.resolve().relative_to(OUTPUT.resolve())
    source_hash = digest(source)
    with Image.open(source) as original:
        original.load()
        converted = original.convert("RGBA" if "A" in original.getbands() else "RGB")
        converted.save(target, "WEBP", quality=quality, method=6, exact=True)
        with Image.open(target) as runtime:
            runtime.load()
            if runtime.size != original.size:
                raise ValueError(f"Dimensions changed: {asset_id}")
            if "A" in converted.getbands():
                delta = ImageChops.difference(converted.getchannel("A"), runtime.convert("RGBA").getchannel("A"))
                if delta.getbbox() is not None:
                    raise ValueError(f"Alpha changed: {asset_id}")
    if digest(source) != source_hash:
        raise ValueError(f"Source changed: {asset_id}")
    frames = [{key: rect[key] for key in ("index", "label", "x", "y", "width", "height")} for rect in asset["frameRects"]]
    for rect in frames:
        if rect["x"] < 0 or rect["y"] < 0 or rect["x"] + rect["width"] > asset["width"] or rect["y"] + rect["height"] > asset["height"]:
            raise ValueError(f"Frame outside texture: {asset_id}")
    return {"id": asset_id, "name": asset["nameKo"], "category": asset["category"], "url": f"/game-assets/{asset_id}.webp", "width": asset["width"], "height": asset["height"], "frames": frames, "bytes": target.stat().st_size, "sourceBytes": source.stat().st_size, "sourceSha256": source_hash, "sha256": digest(target)}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--quality", type=int, default=92)
    args = parser.parse_args()
    if not 80 <= args.quality <= 100:
        raise ValueError("Quality must be between80 and100")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((SOURCE / "manifest.json").read_text(encoding="utf-8"))
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda asset: prepare(asset, args.quality), manifest["assets"]))
    catalog = {"version": "1.0", "quality": args.quality, "sourceFilesPreserved": True, "frameCoordinatesPreserved": True, "alphaExact": True, "sourceBytes": sum(a["sourceBytes"] for a in results), "runtimeBytes": sum(a["bytes"] for a in results), "assets": {a["id"]: a for a in results}}
    serialized = json.dumps(catalog, ensure_ascii=False, indent=2)
    (OUTPUT / "asset-map.json").write_text(serialized, encoding="utf-8")
    presentation = ROOT / "src/presentation"
    presentation.mkdir(parents=True, exist_ok=True)
    (presentation / "assetCatalog.generated.json").write_text(serialized, encoding="utf-8")
    print(json.dumps({"assets": len(results), "sourceBytes": catalog["sourceBytes"], "runtimeBytes": catalog["runtimeBytes"], "ratio": round(catalog["runtimeBytes"] / catalog["sourceBytes"], 4), "alphaExact": True, "originalsUnchanged": True}, ensure_ascii=False))


if __name__ == "__main__":
    main()
