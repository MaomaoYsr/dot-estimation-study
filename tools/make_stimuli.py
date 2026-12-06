"""Generate the dot-estimation images for the anchoring study.

All images share the same size, background, dot size and colour. Dots never
overlap. A fixed random seed makes the set reproducible: running this script
again produces byte-identical positions.

Usage:  python tools/make_stimuli.py    (writes stimuli/*.png and tools/answer_key.csv)
"""
import csv
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

SEED = 5306
WIDTH_PX, HEIGHT_PX, DPI = 960, 600, 100
DOT_RADIUS = 6        # pixels
MIN_GAP = 8           # minimum empty space between two dots, pixels
MARGIN = 24           # keep dots this far from the edge, pixels

PRACTICE = [("practice_60", 60)]
TESTS = [(f"test_{n:03d}", n) for n in range(80, 151, 10)]   # 80, 90, ..., 150

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "stimuli")


def place_dots(n, rng):
    """Rejection-sample n non-overlapping dot centres."""
    min_dist = 2 * DOT_RADIUS + MIN_GAP
    pts = []
    tries = 0
    while len(pts) < n:
        tries += 1
        if tries > 200000:
            raise RuntimeError(f"could not place {n} dots")
        x = rng.uniform(MARGIN, WIDTH_PX - MARGIN)
        y = rng.uniform(MARGIN, HEIGHT_PX - MARGIN)
        if all((x - px) ** 2 + (y - py) ** 2 >= min_dist ** 2 for px, py in pts):
            pts.append((x, y))
    return np.array(pts)


def draw(points, path):
    fig = plt.figure(figsize=(WIDTH_PX / DPI, HEIGHT_PX / DPI), dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, WIDTH_PX)
    ax.set_ylim(0, HEIGHT_PX)
    ax.set_aspect("equal")
    ax.axis("off")
    fig.patch.set_facecolor("white")
    for x, y in points:
        ax.add_patch(plt.Circle((x, y), DOT_RADIUS, color="black", linewidth=0))
    fig.savefig(path, dpi=DPI, facecolor="white")
    plt.close(fig)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    rng = np.random.default_rng(SEED)
    rows = []
    for name, n in PRACTICE + TESTS:
        pts = place_dots(n, rng)
        assert len(pts) == n
        draw(pts, os.path.join(OUT_DIR, name + ".png"))
        rows.append({"image_id": name, "file": f"stimuli/{name}.png", "true_count": n,
                     "role": "practice" if name.startswith("practice") else "test"})
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "answer_key.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["image_id", "file", "true_count", "role"])
        w.writeheader()
        w.writerows(rows)
    print(f"wrote {len(rows)} images to {OUT_DIR}")


if __name__ == "__main__":
    main()
