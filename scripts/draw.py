# /// script
# requires-python = ">=3.12"
# dependencies = ["mflux==0.25.0"]
# ///
"""Draw a picture of every treat in data/looks.csv, on a Mac with Apple silicon.

    uv run scripts/draw.py                          everything that hasn't been drawn yet
    uv run scripts/draw.py --only Claclo --again    just one, or everything from one country
    uv run scripts/draw.py --style "Neon cyberpunk poster of {look}. Plain pure white background." --out drawings-cyberpunk

looks.csv says what each thing looks like, and the style says how to draw it, so you can change either.
Not on a Mac? Any image generator will do. Save each one as drawings/<picture>.png and carry on.

The first run downloads the model (FLUX.2 klein 4B, about 6 GB). It needs about 8 GB of free memory.
"""
import argparse
import csv
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STYLE = (
    "A charming picture book illustration of {look}. Bold dark outlines, simple shapes, warm true to life colours, "
    "soft shading, clearly recognisable to a young child. Centred, the whole thing in view with space around it, "
    "plain pure white background. No text, no letters."
)
MEMORY_LIMIT = 9  # GB. It stops, rather than taking the rest of the computer down with it

parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
parser.add_argument("--only", action="append", help="a treat or a country. You can use it more than once")
parser.add_argument("--again", action="store_true", help="redraw things that have already been drawn")
parser.add_argument("--style", default=STYLE, help="has to have {look} in it")
parser.add_argument("--seed", type=int, default=7, help="try another number if you don't like what you get")
parser.add_argument("--size", type=int, default=512)
parser.add_argument("--out", type=Path, default=ROOT / "drawings")
args = parser.parse_args()
if "{look}" not in args.style:
    parser.error("--style has to have {look} in it")

with open(ROOT / "data" / "looks.csv", encoding="utf-8", newline="") as file:
    rows = list(csv.DictReader(file))
if args.only:
    wanted = {name.casefold() for name in args.only}
    rows = [row for row in rows if {row["treat"].casefold(), row["country"].casefold()} & wanted]
    if not rows:
        sys.exit("Nothing called that in data/looks.csv")
args.out.mkdir(parents=True, exist_ok=True)
rows = [row for row in rows if args.again or not (args.out / f"{row['picture']}.png").exists()]
if not rows:
    sys.exit("Nothing to draw. Use --again to redraw.")

import mlx.core as mx  # noqa: E402 (slow to load, so only once we know there's something to do)
from mflux.models.common.config.model_config import ModelConfig  # noqa: E402
from mflux.models.flux2.variants import Flux2Klein  # noqa: E402

model = Flux2Klein(quantize=6, model_config=ModelConfig.flux2_klein_4b())
# Read all of it in now. Otherwise it goes back to the disk for every single picture.
mx.eval(model.parameters())

start = time.time()
for done, row in enumerate(rows, 1):
    image = model.generate_image(
        seed=args.seed, prompt=args.style.replace("{look}", row["look"]),
        num_inference_steps=4, width=args.size, height=args.size,
    )
    # Under another name first, so that stopping half way never leaves half a picture.
    unfinished = args.out / "unfinished.png"
    image.save(path=str(unfinished), overwrite=True)
    unfinished.replace(args.out / f"{row['picture']}.png")
    left = (time.time() - start) / done * (len(rows) - done)
    print(f"{done}/{len(rows)} {row['country']}: {row['treat']} ({left / 60:.0f} minutes to go)", flush=True)
    if mx.get_peak_memory() / 1e9 > MEMORY_LIMIT:
        sys.exit(f"Using more than {MEMORY_LIMIT} GB of memory, so stopping")
