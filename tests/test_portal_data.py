"""The portal files must reproduce the raw tables exactly. Run: python tests/test_portal_data.py"""
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "portal" / "data"
MANIFEST = json.loads((DATA / "manifest.json").read_text())


def check(s):
    df = pd.read_csv(ROOT / s["table"])
    assert len(df) == s["total"]
    assert df.gene.value_counts().to_dict() == s["counts"]
    files = {p.stem if p.suffix == ".bin" else p.name for p in (DATA / "spots" / s["id"]).iterdir()}
    assert files == set(s["counts"])
    b, top, (w, h) = MANIFEST["densityBin"][s["panel"]], s["densityTop"], s["bins"]
    for gene, rows in df.groupby("gene"):
        xy = np.fromfile(DATA / "spots" / s["id"] / f"{gene}.bin", "<u2").reshape(-1, 2)
        assert (np.sort(xy, axis=0) == np.sort(rows[["x", "y"]].to_numpy(), axis=0)).all()
        assert (xy == rows[["x", "y"]].to_numpy()).all()
        assert (xy < [s["width"], s["height"]]).all(), (s["id"], gene)
        sheet = np.asarray(Image.open(DATA / "density" / s["panel"] / f"{gene}.png"))
        part = sheet[top:top + h, :w]
        assert part.sum() == len(xy) or part.max() == 255
        assert part[xy[0, 1] // b, xy[0, 0] // b] > 0
    for key in ("dzi", "image", "table"):
        assert (ROOT / s[key]).is_file()
    return s["id"]


if __name__ == "__main__":
    assert [sum(s["panel"] == p for s in MANIFEST["sections"]) for p in ("head", "body")] == [13, 5]
    b2 = next(s for s in MANIFEST["sections"] if s["id"] == "body_Slide3_B2")
    # Numbers quoted in the paper for its largest body section.
    assert (b2["total"], b2["counts"]["Act88F"], b2["counts"]["MsR1"]) == (1727479, 510619, 112)
    with ProcessPoolExecutor(4) as pool:
        for sid in pool.map(check, MANIFEST["sections"]):
            print("ok", sid)
