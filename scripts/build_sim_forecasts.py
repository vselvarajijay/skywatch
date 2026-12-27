"""Build the forecasts that Skywatch Sim draws (sim/data/skywatch-forecasts.json).

    python scripts/build_sim_forecasts.py --prepared data/replay-1min/prepared/bay_area --device cpu

Skywatch Sim replays San Francisco Bay traffic on 13 December 2026, noon to 3 pm Pacific. This runs Airspace-JEPA at
every minute of that recording. The Bay Area was a training region; the day is in its test month, so it is
held out by date and not by airspace.

--prepared points at shards of that UTC day windowed every minute (python -m skywatch.preprocess with
window.stride_s: 60). They are not in the published dataset.

The file holds, per minute, each aircraft airborne within 90 km and heard in the last minute as
[hex id, lat, lon, alt, lat, lon, alt, ...]: its last state, then the model's positions, in units of 0.0001 degree
and 10 ft. lead_s gives each point's time in seconds from the minute. The recording's own reports are the actual
path, so they are not repeated here.
"""
import argparse
import dataclasses
import json
import math
from datetime import date, datetime, timezone
from pathlib import Path

import numpy as np

from skywatch import config, hub
from skywatch import inference as sw
from skywatch.data.window import F

ROOT = Path(__file__).resolve().parents[1]
START = datetime(2026, 12, 13, 20, tzinfo=timezone.utc)
MINUTES = 180
EXTENT_KM = 90.0
WINDOW_S = 900

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--prepared", required=True, help="folder of bay_area shards windowed every minute")
ap.add_argument("--device", default="cpu")
ap.add_argument("--revision", default=None, help="tag of the weights on Hugging Face, such as step-2000 (default: the latest)")
ap.add_argument("--out", default=str(ROOT / "sim" / "data" / "skywatch-forecasts.json"))
a = ap.parse_args()

model = sw.load(hub.download_model(revision=a.revision), device=a.device)
K = model.K
mean, std = (np.array(model.release["stats"][k], np.float32) for k in ("mean", "std"))
ref = sw.region("bay_area").ref
KM_PER_DEG = math.pi / 180 * config.EARTH_R / 1000


def lonlat(xy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The inverse of config.enu, from kilometres."""
    return ref[0] + xy[..., 1] / KM_PER_DEG, ref[1] + xy[..., 0] / (KM_PER_DEG * math.cos(math.radians(ref[0])))


cfg = sw.data_config(model, "bay_area", Path(a.prepared))
cfg = dataclasses.replace(cfg, window=dataclasses.replace(cfg.window, stride_s=60))
ds = sw.WindowDataset(cfg, "all", in_memory=False, only=[date(2026, 12, 13)], stride_s=60)
by_cutoff = {float(ds.t0[r[K - 1]]) + WINDOW_S: i for i, r in enumerate(ds.samples)}

minutes = []
for m in range(MINUTES):
    item = ds[by_cutoff[START.timestamp() + 60 * m]]
    f = sw.own_forecasts(model, sw.collate([item]))
    here = item["mask"][K - 1].numpy()
    x = item["tokens"][K - 1][here].numpy() * std + mean
    valid = x[..., F["valid"]] > 0
    last = x.shape[1] - 1 - np.argmax(valid[:, ::-1], 1)
    state = x[np.arange(len(x)), last]
    cur, pos = f["current"].cpu().numpy(), f["position"].cpu().numpy()
    # only aircraft with a report in the last step, so that every path starts at lead_s[0]
    keep = (last == x.shape[1] - 1) & f["fresh"].cpu().numpy() & (state[:, F["on_ground"]] < 0.5) \
        & (cur[:, 3] > 50) & (np.hypot(cur[:, 0], cur[:, 1]) < EXTENT_KM)
    rows = []
    for i in np.flatnonzero(keep):
        path = np.concatenate([cur[i, None, :3], pos[i]])
        lat, lon = lonlat(path[:, :2])
        ints = np.round(np.c_[lat * 1e4, lon * 1e4, path[:, 2] * 100]).astype(int)
        rows.append([f"{int(item['hexid'][here][i]):06x}", *ints.ravel().tolist()])
    minutes.append(rows)
    if m % 30 == 0:
        print(f"minute {m}: {len(rows)} aircraft")

doc = {"model": "vselvarajijay/Airspace-JEPA", "start": START.strftime("%Y-%m-%dT%H:%M:%SZ"), "every_s": 60,
       "held_out": "date", "lead_s": [-10, *(60 * h - 10 for h in sw.HORIZONS_MIN)], "minutes": minutes}
out = Path(a.out)
out.write_text(json.dumps(doc, separators=(",", ":")))
print(f"wrote {out} ({out.stat().st_size / 1e6:.2f} MB, {sum(map(len, minutes))} forecasts)")
