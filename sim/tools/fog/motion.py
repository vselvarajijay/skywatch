"""Estimate cloud-texture displacement between consecutive georeferenced scans."""
import argparse
import base64
import json
from pathlib import Path

import numpy as np
from PIL import Image


COLS, ROWS = 23, 25
PATCH = 9  # Radius at half source resolution.
UNITS_PER_PIXEL = 2


def integral(image):
    summed = image.cumsum(axis=0, dtype=np.float64).cumsum(axis=1)
    return np.pad(summed, ((1, 0), (1, 0)))


def patch_mean(summed, x, y):
    left, top, right, bottom = x-PATCH, y-PATCH, x+PATCH+1, y+PATCH+1
    total = summed[bottom, right]-summed[top, right]-summed[bottom, left]+summed[top, left]
    return total / (2*PATCH+1)**2


def scan_alpha(path):
    with Image.open(path) as image:
        w, h = image.size
        alpha = image.getchannel("A").resize((w//2, h//2), Image.Resampling.BOX)
    return (w, h), np.asarray(alpha, dtype=np.float32)


def match(source, target, radius):
    """Find correlated patches on a regular grid. Return displacement in half-size pixels."""
    h, w = source.shape
    x, y = np.meshgrid(np.rint(np.linspace(0, w-1, COLS)).astype(int),
                       np.rint(np.linspace(0, h-1, ROWS)).astype(int))
    # Full windows on both scans are required, including at the survey edges.
    x = x.clip(PATCH, w-1-PATCH)
    y = y.clip(PATCH, h-1-PATCH)
    ref_mean = patch_mean(integral(source), x, y)
    ref_var = (patch_mean(integral(source*source), x, y)-ref_mean**2).clip(0)
    means, squares = integral(target), integral(target*target)
    side = 2*radius+1
    scores = np.full((side, side, ROWS, COLS), -2, dtype=np.float32)
    for iy, dy in enumerate(range(-radius, radius+1)):
        ty = (y+dy).clip(PATCH, h-1-PATCH)
        for ix, dx in enumerate(range(-radius, radius+1)):
            tx = (x+dx).clip(PATCH, w-1-PATCH)
            avg = patch_mean(means, tx, ty)
            var = (patch_mean(squares, tx, ty)-avg**2).clip(0)
            # Rolled pixels outside the survey are excluded by the full-window check.
            shifted = np.roll(target, (-dy, -dx), axis=(0, 1))
            cross = patch_mean(integral(source*shifted), x, y)-ref_mean*avg
            valid = (tx == x+dx) & (ty == y+dy) & (ref_var >= 36) & (var >= 36)
            np.divide(cross, np.sqrt(ref_var*var), where=valid, out=scores[iy, ix])
    best = scores.reshape(side*side, ROWS, COLS).argmax(axis=0)
    iy, ix = np.divmod(best, side)
    gy, gx = np.indices((ROWS, COLS))
    peak = scores[iy, ix, gy, gx]
    good = (peak >= .60) & (peak-scores[radius, radius] >= .035)
    good &= (np.abs(ix-radius) < radius) & (np.abs(iy-radius) < radius)
    return np.stack((ix-radius, iy-radius), axis=-1)*good[..., None]


def consistent(flow, reverse, half_size):
    """A forward match must map back near its starting point in the opposing field."""
    w, h = half_size
    gy, gx = np.indices((ROWS, COLS))
    dest_x = (gx + flow[:,:,0]*(COLS-1)/(w-1)).clip(0, COLS-1)
    dest_y = (gy + flow[:,:,1]*(ROWS-1)/(h-1)).clip(0, ROWS-1)
    x, y = dest_x.astype(int), dest_y.astype(int)
    xx, yy = np.minimum(x+1, COLS-1), np.minimum(y+1, ROWS-1)
    fx, fy = (dest_x-x)[...,None], (dest_y-y)[...,None]
    back = (1-fy)*((1-fx)*reverse[y,x]+fx*reverse[y,xx]) + fy*((1-fx)*reverse[yy,x]+fx*reverse[yy,xx])
    magnitude = np.linalg.norm(flow, axis=2)
    tolerance = 1.5+.30*magnitude
    good = (np.linalg.norm(back, axis=2) > .5) & (np.linalg.norm(flow+back, axis=2) <= tolerance)
    return flow*good[...,None]


def build_motion(frames, output_dir, recording="fog"):
    """Encode signed dx/dy in original image pixels, row-major, with x east and y south."""
    size, source = scan_alpha(output_dir/frames[0]["file"])
    half_size = source.shape[::-1]
    pairs = []
    for previous, current in zip(frames, frames[1:]):
        current_size, target = scan_alpha(output_dir/current["file"])
        if current_size != size:
            raise ValueError("Cloud scans must use the same image grid")
        seconds = current["sec"]-previous["sec"]
        if seconds <= 0:
            raise ValueError("Cloud scan times must be strictly increasing")
        radius = min(28, max(3, round(20*seconds/900)))
        forward, backward = match(source, target, radius), match(target, source, radius)
        def encode(flow, reverse):
            field = consistent(flow, reverse, half_size)
            raw = np.rint(field*(np.asarray(size)/half_size)*UNITS_PER_PIXEL).astype(np.int8)
            return base64.b64encode(raw.tobytes()).decode("ascii")
        pairs.append({"from": previous["sec"], "to": current["sec"],
                      "forward": encode(forward, backward), "backward": encode(backward, forward)})
        source = target
    payload = dict(width=size[0], height=size[1], cols=COLS, rows=ROWS, unitsPerPixel=UNITS_PER_PIXEL,
                   pairs=pairs)
    (output_dir/f"{recording}-motion.json").write_text(json.dumps(payload, separators=(",", ":"))+"\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).resolve().parents[2]/"data"/"build")
    parser.add_argument("--recording", choices=["fog","clear","dense","clear-wed"], default="fog")
    args = parser.parse_args()
    frames = json.loads((args.output_dir/f"{args.recording}-weather.json").read_text())["frames"]
    build_motion(frames, args.output_dir, args.recording)
