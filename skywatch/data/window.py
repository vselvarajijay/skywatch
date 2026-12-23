"""Clean points to 15-minute windows of aircraft tokens.

Everything the encoder sees is causal: a step is dropped when it was interpolated towards a report
from after the window ended, weather is the latest METAR already issued, and each aircraft's state
and airport come from the window alone, not from where the flight later went.
"""
from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import holidays
import numpy as np
import polars as pl

from skywatch.config import MAX_AIRPORTS, NM_M, Region, Window, enu
from skywatch.data import label as lab
from skywatch.data import weather
from skywatch.data.clean import CATEGORIES

FEATURES = ["x_km", "y_km", "alt_kft", "gs_kt", "sin_track", "cos_track", "vrate_kfpm", "on_ground", "interpolated",
            "valid", "apt_e", "apt_n", "agl_kft"]
F = {f: i for i, f in enumerate(FEATURES)}
# Not normalised: flags and unit vectors.
RAW_FEATURES = ["sin_track", "cos_track", "on_ground", "interpolated", "valid"]
STATES = ["enroute", "approach", "climbout", "landed", "took_off", "surface"]
APT_SCALE_KM = 0.5         # asinh(distance / this): metres matter on the taxiways, not 50 km out
AIRPORT_NM = 10.0
NO_AIRPORT = MAX_AIRPORTS   # token airport index when no primary airport is within AIRPORT_NM
CONTEXT = ["tod_sin", "tod_cos", "dow_sin", "dow_cos", "holiday"]


def grid(seg, t, values: dict[str, np.ndarray], held: dict[str, np.ndarray], step: int):
    """Resample every segment at multiples of step. Returns tick number, row of the report at or before
    it, the interpolated and the held columns, the time of the report after it, and whether the nearest
    real report is more than half a step away."""
    first = np.flatnonzero(np.r_[True, np.diff(seg) != 0])
    last = np.r_[first[1:], len(seg)] - 1
    k0, k1 = np.ceil(t[first] / step).astype(np.int64), np.floor(t[last] / step).astype(np.int64)
    n = np.maximum(0, k1 - k0 + 1)
    which = np.repeat(np.arange(len(first)), n)
    tick = np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n) + k0[which]
    at = tick * float(step)
    # One searchsorted over all segments: shift each onto its own stretch of a common axis.
    base, span = t.min(), t.max() - t.min() + 1.0
    num = np.repeat(np.arange(len(first)), last - first + 1)
    hi = np.searchsorted((t - base) + num * span, (at - base) + which * span, side="left")
    hi = np.clip(hi, first[which], last[which])
    lo = np.where(t[hi] > at, hi - 1, hi)
    lo = np.maximum(lo, first[which])
    w = np.where(hi > lo, (at - t[lo]) / np.maximum(t[hi] - t[lo], 1e-9), 0.0)
    out = {k: v[lo] + (v[hi] - v[lo]) * w for k, v in values.items()}
    out |= {k: v[lo] for k, v in held.items()}
    return tick, lo, out, t[hi], np.minimum(at - t[lo], t[hi] - at) > step / 2


def build(df: pl.DataFrame, region: Region, w: Window, metars: dict, day_start: float, t_begin: float, t_end: float,
          max_gap_s: float, with_next: bool = False) -> tuple:
    """Tokens [n, steps, features], their metadata, the day's windows and the day's events.

    with_next adds a fifth result, [n, steps] uint8: seconds from each step to the report after it (the one it
    was interpolated towards; 255 where there is no step). Forecast targets use it to stop at their own patch.

    df holds the day plus a few hours either side, clean and sorted by hex then time; t_begin and
    t_end bound what was downloaded."""
    t = df["t"].to_numpy()
    hid = df["hex"].rle_id().to_numpy()
    seg = np.cumsum(np.r_[True, (np.diff(hid) != 0) | (np.diff(t) > max_gap_s)]) - 1
    ev, phase = lab.label(df, seg, region, t_end, t_begin)

    tr = np.radians(df["track"].to_numpy().astype(float))
    tick, row, v, nxt, interp = grid(
        seg, t,
        {"x": df["x"].to_numpy(), "y": df["y"].to_numpy(), "alt": df["alt"].to_numpy().astype(float),
         "gs": df["gs"].to_numpy().astype(float), "s": np.nan_to_num(np.sin(tr)), "c": np.nan_to_num(np.cos(tr))},
        {"vrate": df["vrate"].to_numpy().astype(float), "ground": df["ground"].to_numpy()}, w.step_s)
    norm = np.hypot(v["s"], v["c"])
    norm[norm < 1e-3] = 1.0

    per_stride, n_win = w.stride_s // w.step_s, 86400 // w.stride_s
    w0 = int(day_start) // w.stride_s
    win, src = [], []
    for back in range(w.length_s // w.stride_s):          # each tick is in this many overlapping windows
        k = tick // per_stride - back
        ok = (k >= w0) & (k < w0 + n_win) & (nxt < (k * w.stride_s + w.length_s))
        win.append(k[ok] - w0)
        src.append(np.flatnonzero(ok))
    win, src = np.concatenate(win), np.concatenate(src)
    step = tick[src] - (win + w0) * per_stride
    key = win * (hid.max() + 1) + hid[row[src]]
    uniq, tok, count = np.unique(key, return_inverse=True, return_counts=True)

    n = len(uniq)
    X = np.zeros((n, w.steps, len(FEATURES)), np.float32)
    for f, val in {"x_km": v["x"] / 1000, "y_km": v["y"] / 1000, "alt_kft": v["alt"] / 1000, "gs_kt": v["gs"],
                   "sin_track": v["s"] / norm, "cos_track": v["c"] / norm, "vrate_kfpm": np.where(v["ground"], 0, v["vrate"] / 1000),
                   "on_ground": v["ground"], "interpolated": interp, "valid": np.ones(len(tick))}.items():
        X[tok, step, F[f]] = val[src]
    if with_next:
        NX = np.full((n, w.steps), 255, np.uint8)
        NX[tok, step] = np.clip(np.ceil(nxt[src] - tick[src] * float(w.step_s)), 0, 254).astype(np.uint8)
    valid = X[..., F["valid"]] > 0
    steps = np.arange(w.steps)
    i1 = np.where(valid, steps, -1).max(1)
    i0 = np.where(valid, steps, w.steps).min(1)
    rows = np.arange(n)
    first, last = X[rows, i0], X[rows, i1]
    final_src = np.zeros(n, np.int64)                      # grid row of each token's last valid step
    final_src[tok[step == i1[tok]]] = src[step == i1[tok]]

    apt_xy = np.array([enu(a.lat, a.lon, *region.ref) for a in region.airports]) / 1000
    elev = np.array([a.elev_ft for a in region.airports]) / 1000
    d = np.hypot(last[:, None, 0] - apt_xy[:, 0], last[:, None, 1] - apt_xy[:, 1])
    near, dist_nm = d.argmin(1), d.min(1) * 1000 / NM_M
    for f, ax in (("apt_e", 0), ("apt_n", 1)):
        X[..., F[f]] = np.where(valid, np.arcsinh((X[..., ax] - apt_xy[near, ax][:, None]) / APT_SCALE_KM), 0)
    # Height above the nearest primary airport: Denver's pattern altitude is not Miami's.
    X[..., F["agl_kft"]] = np.where(valid, X[..., F["alt_kft"]] - elev[near][:, None], 0)

    g0, g1 = first[:, F["on_ground"]] > 0, last[:, F["on_ground"]] > 0
    agl, climb = last[:, F["alt_kft"]] - elev[near], last[:, F["alt_kft"]] - first[:, F["alt_kft"]]
    low = (dist_nm < 15) & (agl < 6)
    state = np.select([g1 & ~g0, g0 & ~g1, g1, low & (climb < -0.5), low & (climb > 0.5)], [3, 4, 5, 1, 2], 0)
    xy = np.where(valid[..., None], X[..., :2], np.nan)
    extent_m = np.hypot(*(np.nanmax(xy, 1) - np.nanmin(xy, 1)).T) * 1000
    parked = g0 & g1 & (extent_m < w.parked_m)
    r_final = row[final_src]
    meta = pl.DataFrame({
        "window": (uniq // (hid.max() + 1)).astype(np.int32), "hex": df["hex"].gather(r_final),
        "flight": df["flight"].gather(r_final), "type": df["type"].gather(r_final),
        "category": df["category"].gather(r_final).replace_strict(CATEGORIES, list(range(len(CATEGORIES))), return_dtype=pl.Int8),
        "airport": np.where(dist_nm < AIRPORT_NM, near, NO_AIRPORT).astype(np.int8),
        "state": state.astype(np.int8), "phase": phase[r_final].astype(str), "steps": count.astype(np.int16),
        "dist_nm": dist_nm.astype(np.float32), "parked": parked}).with_row_index("i")

    n_parked = meta.filter("parked").group_by("window").len("n_parked")
    meta = meta.filter(pl.col("steps") >= w.min_steps)
    if w.drop_parked:
        meta = meta.filter(~pl.col("parked"))
    wanted = meta.group_by("window").len("n_wanted")
    # Over the cap, the aircraft furthest from the primary airports go first.
    if w.max_aircraft is not None:
        meta = meta.sort("window", "dist_nm").filter(pl.int_range(pl.len()).over("window") < w.max_aircraft).sort("window", "hex")

    t0 = day_start + np.arange(n_win) * w.stride_s
    end = t0 + w.length_s
    heard = np.zeros(int((86400 + w.length_s) // 60), bool)
    minute = ((t - day_start) // 60).astype(int)
    heard[minute[(minute >= 0) & (minute < len(heard))]] = True
    quiet = np.array([(~heard[int(k * w.stride_s // 60):int((k * w.stride_s + w.length_s) // 60)]).any() for k in range(n_win)])
    cols: dict = {"window": np.arange(n_win, dtype=np.int32), "t0": t0,
                  "usable": (t0 >= t_begin) & (end <= t_end) & ~quiet}
    tz = ZoneInfo(region.timezone)
    local = [datetime.fromtimestamp(e, tz) for e in end]
    days_off = holidays.US(years={x.year for x in local})
    tod = np.array([(x.hour + x.minute / 60) / 24 for x in local]) * 2 * np.pi
    dow = np.array([x.weekday() for x in local]) / 7 * 2 * np.pi
    cols |= {"tod_sin": np.sin(tod), "tod_cos": np.cos(tod), "dow_sin": np.sin(dow), "dow_cos": np.cos(dow),
             "holiday": np.array([float(x.date() in days_off) for x in local])}
    # Per airport, by slot: 0 is the region's centre airport, then the others by distance from it.
    for j, a in enumerate(region.airports):
        m = weather.latest(metars[a.icao], end)
        cols |= {f"wx_{j}_{f}": m[:, k] for k, f in enumerate(weather.FIELDS)}
        for kind in ("landing", "takeoff"):
            et = np.sort(ev.filter((pl.col("kind") == kind) & (pl.col("airport") == a.icao)
                                   & pl.col("runway").is_not_null())["t"].to_numpy())
            cols[f"{kind}s_{j}"] = (np.searchsorted(et, end) - np.searchsorted(et, t0)).astype(np.int16)
        cols[f"flow_{j}"] = lab.flow(ev, a, t0, w.length_s)
    for kind in ("go_around", "holding"):
        et = np.sort(ev.filter((pl.col("kind") == kind) & pl.col("category").is_in(lab.TRANSPORT))["t"].to_numpy())
        cols[f"{kind}s"] = (np.searchsorted(et, end) - np.searchsorted(et, t0)).astype(np.int16)
    windows = pl.DataFrame(cols).join(meta.group_by("window").len("n_tokens"), on="window", how="left") \
        .join(wanted, on="window", how="left").join(n_parked, on="window", how="left") \
        .with_columns(pl.col("n_tokens", "n_wanted", "n_parked").fill_null(0)).sort("window")
    offset = windows["n_tokens"].cum_sum() - windows["n_tokens"]
    tokens = X[meta["i"].to_numpy()].astype(np.float16)
    today = ev.filter(pl.col("t").is_between(day_start, day_start + 86400, closed="left"))
    out = tokens, meta.drop("i", "parked"), windows.with_columns(offset=offset), today
    return (*out, NX[meta["i"].to_numpy()]) if with_next else out
