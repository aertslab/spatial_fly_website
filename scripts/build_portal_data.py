#!/usr/bin/env python3
"""Build the small static files the portal pages load, from the raw tables and DAPI tiles.

Usage: python scripts/build_portal_data.py [--flybase-gtf genes.gtf]

Needs numpy, pandas and Pillow. Writes portal/data/. Without --flybase-gtf the
FlyBase ids already in manifest.json are kept.
"""
import argparse
import json
import re
import shutil
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "portal" / "data"
UM_PER_PX = 0.138  # Janssens et al. 2025, Methods
BIN = {"head": 24, "body": 48}  # density map bin, in image pixels

HEAD = ["Slide1_A8-1", "Slide1_A8-2", "Slide3_A2", "Slide3_B2-2", "Slide3_B2-3", "Slide3_C2",
        "Slide3_D2-2", "Slide3_D2-3", "Slide4_A1", "Slide4_A2", "Slide4_B1", "Slide4_D2-1", "Slide4_D2-3"]
# The five body sections analysed in the paper.
BODY = ["Slide3_B2", "Slide3_D1-1", "Slide3_D1-2", "Slide3_D2-1", "Slide3_D2-2"]

# Marker genes painted on the previews: (genes, colour). Colours match portal/js/common.js.
PREVIEW = {
    "head": [(["para"], "#3d9bff"), (["ninaC"], "#ff7a2e"), (["alrm"], "#00c9a0"), (["moody", "Indy"], "#e85bd0")],
    "body": [(["Act88F"], "#3d9bff"), (["AkhR"], "#ffe04a"), (["alphaTry", "betaTry"], "#00c9a0"),
             (["elav", "Syt1"], "#ff7a2e"), (["TpnC41C"], "#e85bd0")],
}


def section_paths(panel, name):
    """Paths of one section, relative to the repository root."""
    if panel == "head":
        folder, stem, viewer = f"head/head_{name}/data", name, f"head/head_{name}/index.html"
    else:
        stem = f"20254-{name}"
        folder, viewer = f"body/body_{stem}/data", f"body/body_{stem}/index.html"
    if not (ROOT / folder).exists():  # sections kept without a TissUUmaps viewer
        base = f"body/other_slides/{stem}"
        return dict(dzi=f"{base}_DAPI_R.tiff.dzi", image=f"{base}_DAPI_R.tiff.gz",
                    table=f"{base}_results_R_round.csv", tissuumaps=None)
    return dict(dzi=f"{folder}/images/{stem}_DAPI_R.tiff.dzi", image=f"{folder}/images/{stem}_DAPI_R.tiff.gz",
                table=f"{folder}/markers/{stem}_results_R_round.csv", tissuumaps=viewer)


def load_dapi(dzi, width, height, max_px=2400):
    """Stitch the smallest DAPI pyramid level at least `max_px` wide (or the largest one)."""
    tiles = ROOT / dzi.replace(".dzi", "_files")
    top = int(np.ceil(np.log2(max(width, height))))
    level = next(l for l in range(top + 1) if np.ceil(width / 2 ** (top - l)) >= max_px or l == top)
    w, h = (int(np.ceil(v / 2 ** (top - level))) for v in (width, height))
    img = Image.new("L", (w, h))
    for tile in (tiles / str(level)).glob("*.jpg"):
        col, row = map(int, tile.stem.split("_"))
        img.paste(Image.open(tile).convert("L"), (col * 256, row * 256))
    return img


def stretch(img, low=20, high=99.7):
    a = np.asarray(img, dtype=float)
    lo, hi = np.percentile(a, low), max(np.percentile(a, high), 1)
    return np.clip((a - lo) / max(hi - lo, 1), 0, 1)


def gaussian(a, sigma):
    """Separable Gaussian blur of a float image (Pillow only blurs 8-bit images)."""
    r = int(3 * sigma + 1)
    k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * sigma ** 2)).astype("float32")
    k /= k.sum()
    for _ in range(2):
        padded = np.pad(a, ((r, r), (0, 0)))
        a = sum(w * padded[i:i + a.shape[0]] for i, w in enumerate(k)).T
    return a


def preview(dapi, spots, panel, scale):
    """Grey DAPI with a few marker genes added as coloured light, cropped to the tissue.

    Returns the image and its crop box in full-resolution pixels.
    """
    h, w = dapi.shape
    rgb = np.repeat(dapi[..., None].astype("float32"), 3, axis=2) * 0.32
    for genes, colour in PREVIEW[panel]:
        layer = np.zeros((h, w), "float32")
        for g in genes:
            if g in spots:
                xy = (spots[g] * scale).astype(int)
                np.add.at(layer, (np.minimum(xy[:, 1], h - 1), np.minimum(xy[:, 0], w - 1)), 1)
        if not layer.any():
            continue
        # A single transcript in empty tissue reaches full colour; dense genes scale to their 90th percentile.
        sigma = w / 1700
        blurred = gaussian(layer, sigma)
        single = 1 / (2 * np.pi * sigma ** 2)
        alpha = np.clip(blurred / max(single, np.percentile(blurred[blurred > single / 4], 90)), 0, 1)[..., None]
        c = np.array([int(colour[i:i + 2], 16) for i in (1, 3, 5)]) / 255
        rgb = rgb * (1 - alpha) + c * alpha
    lo, hi = np.percentile(np.concatenate(list(spots.values())), [0.3, 99.7], axis=0) * scale
    pad = 0.04 * w
    x0, y0 = np.maximum(lo - pad, 0).astype(int)
    x1, y1 = np.minimum(hi + pad, [w, h]).astype(int)
    crop = [round(float(v) / scale) for v in (x0, y0, x1, y1)]
    return Image.fromarray((np.clip(rgb[y0:y1, x0:x1], 0, 1) * 255).astype("uint8")), crop


def build_section(args):
    panel, name = args
    paths = section_paths(panel, name)
    width, height = (int(re.search(rf'{k}="(\d+)"', (ROOT / paths["dzi"]).read_text()).group(1))
                     for k in ("Width", "Height"))
    df = pd.read_csv(ROOT / paths["table"], usecols=["x", "y", "gene"])
    xy = df[["x", "y"]].to_numpy()
    if not (np.isfinite(xy).all() and (xy >= 0).all() and (xy < 65536).all() and (xy == xy.round()).all()):
        raise ValueError(f"{panel} {name}: coordinates do not fit in uint16")
    sid = f"{panel}_{name}"
    folder = OUT / "spots" / sid
    folder.mkdir(parents=True)
    spots = {g: xy[idx].astype("<u2") for g, idx in df.groupby("gene").indices.items()}
    bins = {}
    b = BIN[panel]
    shape = (int(np.ceil(height / b)), int(np.ceil(width / b)))
    for g, p in spots.items():
        p.tofile(folder / f"{g}.bin")
        bins[g] = np.histogram2d(p[:, 1], p[:, 0], bins=shape, range=[[0, shape[0] * b], [0, shape[1] * b]])[0]

    dapi_img = load_dapi(paths["dzi"], width, height)
    dapi = stretch(dapi_img)
    thumbs = OUT / "thumbs"
    scale = dapi.shape[1] / width
    img, crop = preview(dapi, spots, panel, scale)
    for suffix, px in (("", 720), ("_large", 2000)):
        small = img.copy()
        small.thumbnail((px, px), Image.LANCZOS)
        small.save(thumbs / f"{sid}{suffix}.webp", quality=80)
    Image.fromarray((dapi * 255).astype("uint8")).resize(shape[::-1], Image.LANCZOS).save(
        thumbs / f"{sid}_dapi.webp", quality=70)

    info = dict(id=sid, name=name, panel=panel, width=width, height=height, bins=[shape[1], shape[0]], crop=crop,
                total=len(df), counts={g: len(p) for g, p in sorted(spots.items(), key=lambda t: t[0].lower())},
                imageBytes=(ROOT / paths["image"]).stat().st_size,
                tableBytes=(ROOT / paths["table"]).stat().st_size, **paths)
    return info, bins


def flybase_ids(gtf, genes):
    ids = {}
    with open(gtf) as fh:
        for line in fh:
            m = re.search(r'gene_id "(FBgn\d+)".*?gene_name "([^"]+)"', line)
            if m:
                ids[m.group(2)] = m.group(1)
    return {g: ids[g] for g in genes if g in ids}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--flybase-gtf", help="GTF with gene_id FBgn... and gene_name")
    args = ap.parse_args()

    manifest_path = OUT / "manifest.json"
    old_ids = json.loads(manifest_path.read_text())["flybase"] if manifest_path.exists() else {}
    for sub in ("spots", "density", "thumbs"):
        shutil.rmtree(OUT / sub, ignore_errors=True)
    (OUT / "thumbs").mkdir(parents=True)

    jobs = [("head", n) for n in HEAD] + [("body", n) for n in BODY]
    with ProcessPoolExecutor(4) as pool:
        results = list(pool.map(build_section, jobs))
    sections = [info for info, _ in results]

    for panel in ("head", "body"):
        (OUT / "density" / panel).mkdir(parents=True)
        chosen = [(info, bins) for info, bins in results if info["panel"] == panel]
        w, top = max(i["bins"][0] for i, _ in chosen), 0
        for info, _ in chosen:
            info["densityTop"] = top
            top += info["bins"][1]
        for g in sorted({g for i, _ in chosen for g in i["counts"]}):
            sheet = np.zeros((top, w), "uint8")
            for info, bins in chosen:
                if g in bins:
                    bw, bh = info["bins"]
                    sheet[info["densityTop"]:info["densityTop"] + bh, :bw] = np.minimum(bins[g], 255)
            Image.fromarray(sheet).save(OUT / "density" / panel / f"{g}.png", optimize=True)

    genes = sorted({g for s in sections for g in s["counts"]}, key=str.lower)
    ids = flybase_ids(args.flybase_gtf, genes) if args.flybase_gtf else old_ids
    manifest = dict(umPerPx=UM_PER_PX, densityBin=BIN, genes=genes, flybase=ids, sections=sections)
    manifest_path.write_text(json.dumps(manifest, separators=(",", ":")) + "\n")
    print(f"{len(sections)} sections, {len(genes)} genes, {sum(s['total'] for s in sections):,} transcripts")
    print("no FlyBase id:", [g for g in genes if g not in ids])


if __name__ == "__main__":
    main()
