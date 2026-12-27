"""Build the data for the project site's airspace replay (docs/assets/replay/<region>.json).

    python scripts/build_replay.py                       # every test region, two busy hours each
    python scripts/build_replay.py --region sea --device cuda
    python scripts/build_replay.py --prepared data/replay-1min/prepared      # a forecast every minute
    python scripts/build_replay.py --region bay_area --data data/replay-5min/prepared --prepared data/replay-1min/prepared

Seattle, Boston and Honolulu are held out by airspace: the model never trained on them. The San Francisco Bay
(bay_area: SFO, OAK and SJC) was a training region; its test month is held out by date, like every region's.
Its shards are not in the published dataset: --data points at shards of its test month (python -m
skywatch.preprocess on the raw files, with the release's settings) for the busy-hour search.

--previous step-2000 also runs those older weights on the same samples and writes their positions, in the same order
as the forecasts, to <region>-step-2000.json. The replay draws them for comparison.

--altitudes writes only <region>-altitudes.json: the predicted altitudes (100 ft above sea level) of the forecasts already
in <region>.json, in the same order, for the 3D page (docs/sim-gta6.html).

The published test shards are windowed every 5 minutes, so by default the model forecasts every 5 minutes.
--prepared points at shards of the same days windowed every minute (python -m skywatch.preprocess with
window.stride_s: 60, one folder per region), and the model then forecasts every minute. Its windows are
still 15 minutes long and 15 minutes apart, as in training; only where the cutoff may fall changes.

For each region it picks the busiest hours of the test month (the most aircraft airborne within 70 km), then
runs Airspace-JEPA at every 5-minute cutoff of each hour. A file holds, per hour:

  tracks     every aircraft's reported path at 20 s steps, from 15 minutes before the first cutoff to 15 minutes
             after the last one, in units of 10 m east / north of the airport and 100 ft, with its flight number (f) and type (ty) if --prepared or --data has them
  forecasts  per cutoff (every 5 minutes, or every minute with --prepared), for each aircraft airborne and heard in the last minute: the model's positions at
             1, 2, 5, 10 and 15 minutes, the straight-line positions, and the 10-minute spread (1 sigma)

and, once per region, the runways (skywatch/configs/airports.yaml) and coastline and lake outlines from Natural
Earth (public domain), clipped to the map. The outlines are downloaded once into --cache.
"""
import argparse
import dataclasses
import json
import math
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import polars as pl
import torch

from skywatch import config, hub
from skywatch import inference as sw
from skywatch.data.window import F

ROOT = Path(__file__).resolve().parents[1]
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{}.geojson"
NAMES = {"sea": "Seattle–Tacoma", "bos": "Boston Logan", "hnl": "Honolulu", "bay_area": "San Francisco Bay"}
HELD_OUT = {"bay_area": "date"}                     # the rest: "airspace"
EXTENT_KM = 70.0          # the busy-hour count and the outlines cover this half-width
TRACK_STEP_S = 20
TRACK_S = 300             # tracks are read from the cutoffs 5 minutes apart

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--region", choices=[*hub.REGIONS, "bay_area"], action="append",
                help="default: the test regions in the published dataset")
ap.add_argument("--data", help="folder of <region>/ shards of the test month, windowed every 5 minutes "
                               "(default: the published dataset)")
ap.add_argument("--hours", type=int, default=2, help="busy hours per region, on different days")
ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
ap.add_argument("--cache", default=str(ROOT / "data" / "natural-earth"))
ap.add_argument("--prepared", help="folder of <region>/ shards windowed every minute (see above)")
ap.add_argument("--previous", help="tag of older weights to compare with, such as step-2000")
ap.add_argument("--altitudes", action="store_true", help="write only the predicted altitudes (see above)")
ap.add_argument("--out", default=str(ROOT / "docs" / "assets" / "replay"))
a = ap.parse_args()

model = sw.load(device=a.device)
previous = sw.load(hub.download_model(revision=a.previous), device=a.device) if a.previous else None
if previous:
    assert previous.release["stats"] == model.release["stats"], "the two models normalise their inputs differently"
K = model.K
mean, std = (np.array(model.release["stats"][k], np.float32) for k in ("mean", "std"))
days = hub.parse_days(f"{hub.TEST_MONTH[0]}:{hub.TEST_MONTH[1]}")


def last_reports(item: dict) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Raw tokens of the last past window, the index of each aircraft's last report, and the hex ids."""
    m = item["mask"][K - 1].numpy()
    x = item["tokens"][K - 1][m].numpy() * std + mean
    v = x[..., F["valid"]] > 0
    last = x.shape[1] - 1 - np.argmax(v[:, ::-1], 1)
    return x, last, item["hexid"][m].numpy()


def airborne(x: np.ndarray, last: np.ndarray) -> np.ndarray:
    xl = x[np.arange(len(x)), last]
    fresh = x.shape[1] - last <= 6
    return fresh & (xl[:, F["on_ground"]] < 0.5) & (np.hypot(xl[:, F["x_km"]], xl[:, F["y_km"]]) < EXTENT_KM)


def busy_hours(ds) -> list[float]:
    """Cutoff of the first window of the busiest hours (mean airborne count over its 15-minute samples), one
    per day."""
    t, n = [], []
    for i in range(len(ds)):
        item = ds[i]
        x, last, _ = last_reports(item)
        t.append(float(item["t0"]) + 900)
        n.append(int(airborne(x, last).sum()))
    t, n = np.array(t), np.array(n)
    score = {c: n[(t >= c) & (t < c + 3600)].mean() for c in t if ((t >= c) & (t < c + 3600)).sum() == 4}
    picked: list[float] = []
    for c in sorted(score, key=score.get, reverse=True):
        day = datetime.fromtimestamp(c, timezone.utc).date()
        if all(datetime.fromtimestamp(p, timezone.utc).date() != day for p in picked):
            picked.append(c)
        if len(picked) == a.hours:
            break
    return picked


def outlines(ref: tuple[float, float]) -> list[list[int]]:
    """Natural Earth coastline and lake outlines inside the map, as flat [x0, y0, x1, y1, ...] in 10 m units."""
    cache = Path(a.cache)
    cache.mkdir(parents=True, exist_ok=True)
    out = []
    for name in ("ne_10m_coastline", "ne_10m_lakes"):
        path = cache / f"{name}.geojson"
        if not path.exists():
            urllib.request.urlretrieve(NE.format(name), path)
        for feat in json.loads(path.read_text())["features"]:
            g = feat["geometry"]
            lines = {"LineString": [g["coordinates"]], "MultiLineString": g["coordinates"],
                     "Polygon": g["coordinates"], "MultiPolygon": [r for p in g["coordinates"] for r in p]}[g["type"]]
            for line in lines:
                p = np.array(line, np.float64)
                x, y = config.enu(p[:, 1], p[:, 0], *ref)
                x, y = x / 1000, y / 1000
                inside = (np.abs(x) < EXTENT_KM * 1.6) & (np.abs(y) < EXTENT_KM * 1.6)
                # keep runs of points inside, with one point either side so lines reach the edge
                keep = inside | np.r_[inside[1:], False] | np.r_[False, inside[:-1]]
                runs = np.split(np.arange(len(x)), np.flatnonzero(np.diff(keep.astype(int)) != 0) + 1)
                for r in runs:
                    if len(r) > 1 and keep[r[0]]:
                        out.append(np.round(np.c_[x[r], y[r]] * 100).astype(int).ravel().tolist())
    return out


def runways(apt: config.Airport, ref: tuple[float, float]) -> list[list[int]]:
    """Each runway as [x0, y0, x1, y1] in 10 m units from ref, from its start along its true heading."""
    out = []
    for r in apt.runways:
        x0, y0 = (v / 1000 for v in config.enu(r.lat, r.lon, *ref))
        km, h = r.length_ft * 0.0003048, math.radians(r.heading)
        out.append([round(v * 100) for v in (x0, y0, x0 + km * math.sin(h), y0 + km * math.cos(h))])
    return out


def flight_names(clean: Path, start: float, end: float) -> dict[str, tuple[str, str]]:
    """Flight number (or registration) and aircraft type reported by each hex id between two times, from the cleaned
    reports that preprocessing leaves beside the shards."""
    day = lambda t: datetime.fromtimestamp(t, timezone.utc).date()
    files = [clean / f"{d}.parquet" for d in sorted({day(start), day(end)})]
    files = [p for p in files if p.exists()]
    if not files:
        return {}
    df = pl.concat([pl.read_parquet(p, columns=["hex", "flight", "type", "t"]) for p in files])
    df = df.filter(pl.col("t").is_between(start, end)).with_columns(pl.col("flight").str.strip_chars().replace("", None))
    df = df.group_by("hex").agg(pl.col("flight", "type").drop_nulls().mode().sort().first())
    return {h: (f or "", t or "") for h, f, t in df.iter_rows()}


def hour(ds, by_cutoff: dict, start: float, every_s: int) -> dict:
    """Tracks and forecasts for an hour of cutoffs every every_s seconds from start; tracks run 15 minutes
    either side."""
    cut = [start + k * every_s for k in range(3600 // every_s)]
    track_samples = sorted(set(cut) | {start + k * TRACK_S for k in range(3600 // TRACK_S + 3)})
    t_lo, t_hi = start - 900, cut[-1] + 900
    pts: dict[int, dict[int, tuple]] = {}
    fc: list[list] = []
    older: list[list] = []
    alt: list[list] = []
    older_alt: list[list] = []
    for c in track_samples:
        item = ds[by_cutoff[c]]
        x, last, hexid = last_reports(item)
        t0 = c - 900
        for i, h in enumerate(hexid if (c - start) % TRACK_S == 0 else ()):
            v = x[i, :, F["valid"]] > 0
            for k in np.flatnonzero(v):
                t = t0 + 10 * k
                if (t - t_lo) % TRACK_STEP_S == 0 and t_lo <= t <= t_hi:
                    s = x[i, k]
                    pts.setdefault(int(h), {})[int(t)] = (s[F["x_km"]], s[F["y_km"]], s[F["alt_kft"]], s[F["on_ground"]])
        if c not in cut:
            continue
        batch = sw.collate([item])
        f = sw.own_forecasts(model, batch)
        cur = f["current"].cpu().numpy()
        keep = airborne(x, last) & f["fresh"].cpu().numpy() & (cur[:, 3] > 50)
        pos, dr = f["position"].cpu().numpy(), f["dead_reckoning"].cpu().numpy()
        h10 = f["mixture"]["horizons_min"].index(10)
        w = f["mixture"]["weight"].cpu().numpy()[:, h10]
        sig = f["mixture"]["sigma_km"].cpu().numpy()[:, h10]
        row = []
        for i in np.flatnonzero(keep):
            straight = cur[i, :2] + dr[i, :, :2]
            row.append({"id": int(hexid[i]),
                        "p": np.round(pos[i, :, :2] * 100).astype(int).ravel().tolist(),
                        "s": np.round(straight * 100).astype(int).ravel().tolist(),
                        "r": round(float((w[i] * sig[i]).sum()), 2)})
        fc.append(row)
        alt.append(np.round(pos[keep, :, 2] * 10).astype(int).tolist())
        if previous:
            old = sw.own_forecasts(previous, batch)["position"].cpu().numpy()
            older.append([np.round(old[i, :, :2] * 100).astype(int).ravel().tolist() for i in np.flatnonzero(keep)])
            older_alt.append(np.round(old[keep, :, 2] * 10).astype(int).tolist())
    ids = sorted(pts)
    tracks = []
    for h in ids:
        ts = sorted(pts[h])
        rows = np.array([pts[h][t] for t in ts])
        tracks.append({"id": f"{h:06x}", "t": [int((t - t_lo) // TRACK_STEP_S) for t in ts],
                       "x": np.round(rows[:, 0] * 100).astype(int).tolist(),
                       "y": np.round(rows[:, 1] * 100).astype(int).tolist(),
                       "a": np.round(rows[:, 2] * 10).astype(int).tolist(),
                       "g": rows[:, 3].round().astype(int).tolist()})
    index = {int(t["id"], 16): n for n, t in enumerate(tracks)}
    for row in fc:
        for r in row:
            r["i"] = index[r.pop("id")]
    return {"start": int(t_lo), "cutoffs": [int(c - t_lo) for c in cut], "tracks": tracks, "forecasts": fc,
            "older": older, "alt": alt, "older_alt": older_alt}


out_dir = Path(a.out)
out_dir.mkdir(parents=True, exist_ok=True)
for region in a.region or hub.REGIONS:
    reg = sw.region(region)
    apt = reg.airports[0]
    region_dir = Path(a.data) / region if a.data else hub.download_data(region, days)
    scan = sw.dataset(model, region, region_dir, days=days, forecast_targets=False)
    starts = busy_hours(scan)
    hours = []
    tz = ZoneInfo(reg.timezone)
    for start in sorted(starts):
        d = datetime.fromtimestamp(start, timezone.utc).date()
        near = sorted({d, d - timedelta(days=1), d + timedelta(days=1)} & set(days))
        if a.prepared:                    # the same days, windowed every minute
            cfg = sw.data_config(model, region, Path(a.prepared) / region)
            cfg = dataclasses.replace(cfg, window=dataclasses.replace(cfg.window, stride_s=60))
            ds, every = sw.WindowDataset(cfg, "all", in_memory=False, only=near, stride_s=60), 60
        else:
            ds, every = sw.dataset(model, region, region_dir, days=near, stride_s=300, forecast_targets=False), 300
        by_cutoff = {float(ds.t0[r[K - 1]]) + 900: i for i, r in enumerate(ds.samples)}
        h = hour(ds, by_cutoff, start, every)
        names = flight_names((Path(a.prepared) if a.prepared else region_dir.parent) / region / "clean", start - 900, start + 4500)
        for t in h["tracks"]:
            t["f"], t["ty"] = names.get(t["id"], ("", ""))
        loc = datetime.fromtimestamp(start, timezone.utc).astimezone(tz)
        h["label"] = f"{loc:%a %b} {loc.day} · {loc:%-I:%M %p}".replace("AM", "am").replace("PM", "pm")
        h["utc"] = datetime.fromtimestamp(start, timezone.utc).strftime("%Y-%m-%d %H:%M")
        h["tz_offset_min"] = int(loc.utcoffset().total_seconds() // 60)
        hours.append(h)
        print(f"{region} {h['utc']} UTC ({h['label']}): {len(h['tracks'])} aircraft, "
              f"{sum(map(len, h['forecasts']))} forecasts")
    doc = {"region": region, "name": NAMES[region], "icao": apt.icao, "timezone": reg.timezone, "units": {"xy": "10 m", "alt": "100 ft"},
           "track_step_s": TRACK_STEP_S, "horizons_min": list(sw.HORIZONS_MIN), "extent_km": EXTENT_KM,
           "held_out": HELD_OUT.get(region, "airspace"),
           "airports": [{"icao": p.icao, "x": round(config.enu(p.lat, p.lon, *reg.ref)[0] / 10),
                         "y": round(config.enu(p.lat, p.lon, *reg.ref)[1] / 10)} for p in reg.airports],
           "runways": [r for p in reg.airports for r in runways(p, reg.ref)], "outlines": outlines(reg.ref), "hours": hours,
           "model": "vselvarajijay/Airspace-JEPA"}
    older, alt, older_alt = ([h.pop(k) for h in hours] for k in ("older", "alt", "older_alt"))
    if a.altitudes:
        kept = json.loads((out_dir / f"{region}.json").read_text())["hours"]
        assert [k["cutoffs"] for k in kept] == [h["cutoffs"] for h in hours], "not the hours in the published file"
        for k, h in zip(kept, hours):
            for one, two in zip(k["forecasts"], h["forecasts"]):
                assert [f["i"] for f in one] == [f["i"] for f in two], "not the forecasts in the published file"
                assert all(abs(p - q) <= 5 for f, g in zip(one, two) for p, q in zip(f["p"], g["p"])), "positions differ"
        path = out_dir / f"{region}-altitudes.json"
        path.write_text(json.dumps({"region": region, "units": "100 ft", "current": alt, "previous": older_alt},
                                   separators=(",", ":")))
        print(f"wrote {path} ({path.stat().st_size / 1e6:.2f} MB)")
        continue
    if a.previous:
        (out_dir / f"{region}-{a.previous}.json").write_text(json.dumps(
            {"region": region, "model": "vselvarajijay/Airspace-JEPA", "revision": a.previous, "hours": older},
            separators=(",", ":")))
    path = out_dir / f"{region}.json"
    path.write_text(json.dumps(doc, separators=(",", ":")))
    print(f"wrote {path} ({path.stat().st_size / 1e6:.2f} MB)")
