# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy", "opencv-python-headless"]
# ///
"""Cut the white background off the pictures in drawings/, and save them small in pictures/ for the web page.

    uv run scripts/cut-out.py                            everything that's new or has changed
    uv run scripts/cut-out.py --from drawings-cyberpunk  somebody else's style

Holes get cut out too, like the middle of a doughnut. If that takes the white out of something that's
meant to be white, put "yes" in the solid column in data/looks.csv.
"""
import argparse
import csv
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SIZE = 256
WHITE = 236  # anything lighter than this, joined up to the edge, is background


def cut_out(picture, solid):
    # A white frame all the way round, so that the background is one piece.
    framed = Image.new("RGB", (picture.width + 4, picture.height + 4), "white")
    framed.paste(picture.convert("RGB"), (2, 2))
    colour = np.array(framed).astype(float)
    light = colour.min(axis=2)

    # Number each patch of white. The one that touches the corner is the background.
    _, patches, sizes, _ = cv2.connectedComponentsWithStats((light >= WHITE).astype(np.uint8), connectivity=4)
    background = patches == patches[0, 0]
    # Holes, like the middle of a doughnut, are as white as the background, all the way across.
    # White food mostly isn't: it has shading.
    for number in np.flatnonzero(sizes[:, cv2.CC_STAT_AREA] > light.size / 1500):
        patch = patches == number
        if not solid and number and number != patches[0, 0] and np.percentile(light[patch], 12) >= 251:
            background |= patch

    # Soften the edge by a pixel, and take the white out of the pixels it was mixed into.
    solid = Image.fromarray(np.where(background, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    alpha = np.where(background, 0, np.array(solid)).astype(float) / 255
    a = np.maximum(alpha, 0.05)[..., None]
    colour = np.where(alpha[..., None] < 1, np.clip((colour - 255 * (1 - a)) / a, 0, 255), colour)
    done = Image.fromarray(np.dstack([colour, alpha * 255]).round().astype(np.uint8), "RGBA")

    done = done.crop(done.getchannel("A").point(lambda v: 255 if v > 20 else 0).getbbox())
    done.thumbnail((SIZE, SIZE), Image.LANCZOS)
    square = Image.new("RGBA", (SIZE, SIZE))
    square.paste(done, ((SIZE - done.width) // 2, (SIZE - done.height) // 2))
    return square


def save(drawing, small, solid):
    with Image.open(drawing) as picture:
        cut_out(picture, solid).save(small, quality=82, method=6)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from", dest="source", type=Path, default=ROOT / "drawings")
    parser.add_argument("--to", type=Path, default=ROOT / "pictures")
    parser.add_argument("--all", action="store_true", help="do them all again")
    args = parser.parse_args()
    args.to.mkdir(parents=True, exist_ok=True)
    with open(ROOT / "data" / "looks.csv", encoding="utf-8", newline="") as file:
        solid = {row["picture"] for row in csv.DictReader(file) if row["solid"]}
    jobs = []
    for drawing in sorted(args.source.glob("*--*.png")):
        small = args.to / (drawing.stem + ".webp")
        if not args.all and small.exists() and small.stat().st_mtime > drawing.stat().st_mtime:
            continue
        jobs.append((drawing, small, drawing.stem in solid))
    with ProcessPoolExecutor() as pool:
        list(pool.map(save, *zip(*jobs))) if jobs else None
    print(f"Cut out {len(jobs)} pictures")
