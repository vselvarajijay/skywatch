"""Rule-based labels: landings, takeoffs, runways, go-arounds, holding, flight phase.

These look at whole flights, so they know the future. They are probe targets and plot colours and
must never be fed to the encoder; the inputs it may see are built in window.py.
"""
from __future__ import annotations

import numpy as np
import polars as pl

from skywatch.config import FT_M, NM_M, Airport, Region, enu

NEAR_NM, LOW_FT = 3.0, 1500.0          # a flight that ends (starts) inside this landed (took off)
FLICKER_S = 5.0                        # air/ground flips shorter than this are noise
BLIND_S = 300.0                        # airborne before and after a shorter gap: still the same flight
TAXI_S = 45 * 60.0
EDGE_M = 5 * NM_M
TRANSPORT = ("A3", "A4", "A5")
EVENTS = {"kind": pl.String, "t": pl.Float64, "hex": pl.String, "flight": pl.String, "category": pl.String,
          "airport": pl.String, "runway": pl.String, "min_agl_ft": pl.Float64}


def wrap180(d):
    return (d + 180.0) % 360.0 - 180.0


def along_cross(x, y, rwy, region: Region):
    """Metres past the landing threshold, and to the right of the centreline."""
    e0, n0 = enu(rwy.lat, rwy.lon, *region.ref)
    h = np.radians(rwy.heading)
    e, n = x - e0, y - n0
    return e * np.sin(h) + n * np.cos(h) - rwy.displaced_ft * FT_M, e * np.cos(h) - n * np.sin(h)


def which_runway(x, y, track, apt: Airport, region: Region, max_cross_m: float = 150.0) -> str | None:
    """The runway these points line up with. Parallels are ~210-230 m apart, so closest centreline wins."""
    best, best_cross = None, max_cross_m
    for r in apt.runways:
        along, cross = along_cross(x, y, r, region)
        ok = (np.abs(wrap180(track - r.heading)) < 20) & (along > -5 * NM_M) & (along < (r.length_ft * FT_M + 2 * NM_M))
        if ok.sum() >= 2 and (c := np.median(np.abs(cross[ok]))) < best_cross:
            best, best_cross = r.name, c
    return best


def deflicker(seg: np.ndarray, t: np.ndarray, ground: np.ndarray) -> np.ndarray:
    ground = ground.copy()
    start = np.flatnonzero(np.r_[True, (np.diff(seg) != 0) | (np.diff(ground.astype(int)) != 0)])
    end = np.r_[start[1:], len(seg)]
    for a, b in zip(start, end):
        inside = a > 0 and b < len(seg) and seg[a - 1] == seg[a] and seg[b] == seg[a]
        if inside and t[b] - t[a] < FLICKER_S:
            ground[a:b] = ground[a - 1]
    return ground


def go_arounds(t, x, y, alt, track, region: Region) -> list[tuple[float, str, str, float]]:
    """(time, airport, runway, lowest height) for each dip below 1,000 ft lined up with a runway that
    climbs away again. The caller passes one airborne run, so nothing here touched down."""
    out = []
    for apt in region.airports:
        near = np.hypot(*(np.array(enu(apt.lat, apt.lon, *region.ref))[:, None] - np.array([x, y]))) < 4 * NM_M
        agl = alt - apt.elev_ft
        low = near & (agl < 1000)
        edge = np.flatnonzero(np.diff(np.r_[0, low.astype(int), 0]))
        for a, b in zip(edge[::2], edge[1::2]):
            if a == 0 or b == len(t):                      # starts or ends low: a takeoff or a landing
                continue
            k = a + int(np.argmin(agl[a:b]))
            before = (t >= t[k] - 90) & (t <= t[k])
            climbed = alt[(t > t[k]) & (t < t[k] + 180)]
            dropped = alt[(t < t[k]) & (t > t[k] - 180)]
            if not len(climbed) or climbed.max() < alt[k] + 500 or not len(dropped) or dropped.max() < alt[k] + 500:
                continue
            if (r := which_runway(x[before], y[before], track[before], apt, region)):
                out.append((float(t[k]), apt.icao, r, float(agl[k])))
    return out


def holding(t, alt, track, agl_min: float = 1500.0, window_s: float = 300.0) -> list[float]:
    """Start times of turns of 270 degrees or more one way within five minutes at steady altitude."""
    ok = ~np.isnan(track)
    if ok.sum() < 10 or t[-1] - t[0] < 60:
        return []
    g = np.arange(t[0], t[-1], 10.0)
    turn = np.interp(g, t[ok], np.degrees(np.unwrap(np.radians(track[ok]))))
    h = np.interp(g, t, alt)
    n = int(window_s // 10)
    out, i = [], 0
    while i < len(g) - 6:
        j = min(len(g), i + n + 1)
        reach = np.flatnonzero(np.abs(turn[i:j] - turn[i]) >= 270)
        if len(reach):
            k = i + reach[0] + 1
            # A circle, not weaving: most of the turning must be in one direction.
            steps = np.diff(turn[i:k])
            if np.ptp(h[i:k]) <= 300 and h[i:k].min() > agl_min and abs(steps.sum()) > 0.9 * np.abs(steps).sum():
                out.append(float(g[i]))
                i = k
                continue
        i += 1
    return out


def label(df: pl.DataFrame, seg: np.ndarray, region: Region, t_end: float, t_begin: float) -> tuple[pl.DataFrame, np.ndarray]:
    """Events, and the phase of every point. df is sorted by hex then time; seg numbers its segments."""
    hx, t, x, y, alt = (df[k].to_numpy() for k in ("hex", "t", "x", "y", "alt"))
    alt = alt.astype(float)
    track = df["track"].to_numpy().astype(float)
    flight, cat = df["flight"].to_numpy(), df["category"].to_numpy()
    ground = deflicker(seg, t, df["ground"].to_numpy())
    phase = np.full(len(t), "other", dtype=object)
    start = np.flatnonzero(np.r_[True, (np.diff(seg) != 0) | (np.diff(ground.astype(int)) != 0)])
    end = np.r_[start[1:], len(t)]
    apts = region.airports
    pos = np.array([enu(a.lat, a.lon, *region.ref) for a in apts])
    if (box := region.bbox) is not None:
        (x0, x1), (y0, y1) = (enu(box["lat"][0], np.array(box["lon"]), *region.ref)[0],
                              enu(np.array(box["lat"]), box["lon"][0], *region.ref)[1])
    else:                                    # a circle: edge_r below is the whole test
        (x0, x1), (y0, y1) = (-np.inf, np.inf), (-np.inf, np.inf)
    events: list[tuple] = []

    def airport_at(i: int) -> Airport | None:
        d = np.hypot(*(pos - [x[i], y[i]]).T)
        a = apts[int(d.argmin())]
        return a if d.min() < NEAR_NM * NM_M and alt[i] - a.elev_ft < LOW_FT else None

    edge_r = float(np.hypot(x, y).max())     # the download is a circle, which may be smaller than the box

    def at_edge(i: int) -> bool:
        return (min(x[i] - x0, x1 - x[i], y[i] - y0, y1 - y[i], edge_r - np.hypot(x[i], y[i])) < EDGE_M
                or alt[i] > region.max_alt_ft - 1500)

    def add(kind: str, i: int, when: float, apt: str, rwy: str | None, agl: float | None = None) -> None:
        events.append((kind, float(when), hx[i], flight[i], cat[i], apt, rwy, agl))

    landed: dict[int, tuple[float, str]] = {}       # run -> landing, takeoff at its ends
    left: dict[int, tuple[float, str]] = {}
    for r, (a, b) in enumerate(zip(start, end)):
        if ground[a]:
            continue
        s = slice(a, b)
        nxt = r + 1 if r + 1 < len(start) and hx[start[r + 1]] == hx[a] else None
        prv = r - 1 if r and hx[start[r - 1]] == hx[a] else None
        # Arrival
        touched = nxt is not None and ground[start[nxt]] and seg[start[nxt]] == seg[a]
        blind = nxt is not None and not ground[start[nxt]] and t[start[nxt]] - t[b - 1] < BLIND_S
        apt = airport_at(b - 1)
        recent = (t[s] > t[b - 1] - 60)
        if apt and (touched or (not blind and t[b - 1] < t_end - 120 and alt[s][recent][0] > alt[b - 1] + 50)):
            when = t[start[nxt]] if touched else t[b - 1]
            tail = np.arange(a, min(len(t), b + 10))
            tail = tail[(hx[tail] == hx[a]) & (t[tail] > when - 60) & (t[tail] < when + 15)]
            add("landing", b - 1, when, apt.icao, which_runway(x[tail], y[tail], track[tail], apt, region))
            landed[r] = (when, apt.short)
        # Departure
        lifted = prv is not None and ground[start[prv]] and seg[start[prv]] == seg[a]
        blind = prv is not None and not ground[start[prv]] and t[a] - t[end[prv] - 1] < BLIND_S
        apt = airport_at(a)
        soon = t[s] < t[a] + 60
        if apt and (lifted or (not blind and t[a] > t_begin + 120 and alt[s][soon][-1] > alt[a] + 50)):
            head = np.arange(max(0, a - 10), b)
            head = head[(hx[head] == hx[a]) & (t[head] > t[a] - 20) & (t[head] < t[a] + 45)]
            add("takeoff", a, t[a], apt.icao, which_runway(x[head], y[head], track[head], apt, region))
            left[r] = (t[a], apt.short)
        for when, icao, rwy, agl in go_arounds(t[s], x[s], y[s], alt[s], track[s], region):
            # Very low passes are touch-and-goes whose wheels-down flag never came.
            add("go_around" if agl > 100 else "touch_and_go", a, when, icao, rwy, agl)
        for when in holding(t[s], alt[s], track[s]):
            add("holding", a, when, "", None)
        # Phase of the airborne run
        if r in landed and r not in left:
            phase[s] = f"arrival_{landed[r][1]}"
        elif r in left and r not in landed:
            phase[s] = f"departure_{left[r][1]}"
        elif r not in landed and r not in left:
            if at_edge(a) and at_edge(b - 1):
                phase[s] = "overflight"
    # Surface movement: after a landing is taxi-in, before a takeoff is taxi-out.
    by_hex: dict[str, list[tuple[float, str, str]]] = {}
    for r, (when, apt) in landed.items():
        by_hex.setdefault(hx[start[r]], []).append((when, "in", apt))
    for r, (when, apt) in left.items():
        by_hex.setdefault(hx[start[r]], []).append((when, "out", apt))
    for a, b in zip(start, end):
        if not ground[a]:
            continue
        best, name = TAXI_S, "surface_other"
        for when, way, apt in by_hex.get(hx[a], ()):
            wait = t[a] - when if way == "in" else when - t[b - 1]
            if -1 <= wait < best:
                best, name = wait, f"taxi_{way}_{apt}"
        phase[a:b] = name
    ev = pl.DataFrame(events, schema=EVENTS, orient="row").sort("t")
    return ev, phase


def flow(ev: pl.DataFrame, apt: Airport, t0: np.ndarray, length_s: float, carry_s: float = 3600.0) -> list[str]:
    """Runway configuration per window, "arrivals|departures" by runway number (SFO west plan: 28|1).
    With no traffic in the window, the last hour's is carried forward; "none" if that is empty too."""
    e = ev.filter((pl.col("airport") == apt.icao) & pl.col("runway").is_not_null())
    sides = []
    for kind in ("landing", "takeoff"):
        k = e.filter(pl.col("kind") == kind)
        t, num = k["t"].to_numpy(), k["runway"].str.strip_chars_end("LRC").to_numpy()
        col = []
        for w in t0:
            now = num[(t >= w) & (t < w + length_s)]
            if not len(now):
                now = num[(t >= w - carry_s) & (t < w)][-5:]
            v, c = np.unique(now.astype(str), return_counts=True)
            col.append(v[c.argmax()] if len(v) else "none")
        sides.append(col)
    return [f"{a}|{d}" for a, d in zip(*sides)]
