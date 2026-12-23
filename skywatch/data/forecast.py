"""Per-aircraft forecast targets: what each aircraft heard before the cutoff did over the next 15 minutes.

The cutoff is the end of the last past window (K-1); the future is window K, which starts there. Targets are
aligned to the aircraft of window K-1, matched by ICAO address. Nothing here reaches the context encoder:
these are labels, and the target encoder's input (fut_tokens) is cut patch by patch so that the token for a
horizon holds no report from after that horizon's patch:

- a step counts only if the report it was interpolated towards is inside the step's own patch;
- a horizon's state is the last real (not interpolated) such step in its patch, and a horizon without one is
  skipped (fut_ok false), never filled with the last known position.

Outcome at each horizon: airborne in the area, on the ground (landed, or still taxiing), left the area (last
heard near the edge of the download circle or the region, or near its height ceiling), or lost coverage
(gone elsewhere, or silent for this patch and heard again later). Absent from window K because of the
aircraft cap counts as lost coverage, not as left.
"""
from __future__ import annotations

import numpy as np

from skywatch.config import NM_M, Data, enu
from skywatch.data.window import F

HORIZONS_MIN = (1, 2, 5, 10, 15)
STATE = ["x_km", "y_km", "alt_kft", "gs_kt", "vrate_kfpm", "sin_track", "cos_track"]
S = [F[f] for f in STATE]
OUTCOMES = ["airborne in the area", "on the ground", "left the area", "lost coverage"]
KT_KM_S = NM_M / 1000 / 3600
EDGE_KM = 6.0
CEILING_KFT = 1.5


class Geometry:
    """Where an aircraft stops being recorded: the backfill's circle around the first airport, the region's box
    and its height ceiling."""

    def __init__(self, cfg: Data, radius_nm: float = 60.0):
        r = cfg.region
        if r.bbox is not None:
            x0, y0 = enu(r.bbox["lat"][0], r.bbox["lon"][0], *r.ref)
            x1, y1 = enu(r.bbox["lat"][1], r.bbox["lon"][1], *r.ref)
            self.box = np.array([x0, x1, y0, y1]) / 1000
        else:                       # a circle region (the US rounds): no box, only its own radius
            self.box = np.array([-np.inf, np.inf, -np.inf, np.inf])
            radius_nm = r.radius_nm
        self.radius_km = radius_nm * NM_M / 1000
        self.ceiling_kft = r.max_alt_ft / 1000

    def near_edge(self, x, y, alt) -> np.ndarray:
        b = self.box
        return ((np.hypot(x, y) > self.radius_km - EDGE_KM) | (x < b[0] + EDGE_KM) | (x > b[1] - EDGE_KM)
                | (y < b[2] + EDGE_KM) | (y > b[3] - EDGE_KM) | (alt > self.ceiling_kft - CEILING_KFT))


def dead_reckoning(cur: np.ndarray, dt_s: np.ndarray) -> np.ndarray:
    """cur [n, 7] raw state, dt_s [n, H] -> displacement [n, H, 3] in km, km, kft: straight on at the reported
    ground speed, track and climb rate."""
    v = cur[:, 3:4] * KT_KM_S * dt_s
    return np.stack([v * cur[:, 5:6], v * cur[:, 6:7], cur[:, 4:5] / 60 * dt_s], -1)


def targets(xa: np.ndarray, xb: np.ndarray, nb_next: np.ndarray, match: np.ndarray, step_s: int, patch_steps: int,
            geo: Geometry) -> dict[str, np.ndarray]:
    """xa [na, L, F] raw context tokens (window K-1); xb [nb, L, F] raw future tokens (window K) with nb_next
    [nb, L] seconds to the next report; match [na] the row in xb of each context aircraft, or -1."""
    na, L, _ = xa.shape
    H = len(HORIZONS_MIN)
    steps = np.arange(L)
    va = xa[..., F["valid"]] > 0
    has = va.any(1)
    last = np.where(has, L - 1 - va[:, ::-1].argmax(1), 0)
    cur = xa[np.arange(na), last][:, S]
    age_s = (L - last) * step_s                          # from the last context step to the cutoff

    fut_tokens = np.zeros_like(xa)
    fut = np.zeros((na, H, len(S)), np.float32)
    dt = np.zeros((na, H), np.float32)
    ok = np.zeros((na, H), bool)
    outcome = np.full((na, H), -1, np.int64)
    m = (match >= 0) & has
    patch_end = (steps // patch_steps + 1) * patch_steps * step_s
    if m.any():
        y = xb[match[m]].copy()
        vb = y[..., F["valid"]] > 0
        causal = vb & (steps * step_s + nb_next[match[m]].astype(np.int64) <= patch_end)
        y[~causal] = 0
        fut_tokens[m] = y
        real = causal & (y[..., F["interpolated"]] == 0)
        heard = vb & (xb[match[m]][..., F["interpolated"]] == 0)
        rows = np.flatnonzero(m)
        for h, mins in enumerate(HORIZONS_MIN):
            lo, hi = (mins - 1) * patch_steps, mins * patch_steps
            r = real[:, lo:hi]
            any_r = r.any(1)
            k = lo + patch_steps - 1 - r[:, ::-1].argmax(1)
            sel = rows[any_r]
            fut[sel, h] = y[any_r, k[any_r]][:, S]
            dt[sel, h] = age_s[sel] + k[any_r] * step_s
            ok[sel, h] = True
    # Outcomes, for every context aircraft
    for h, mins in enumerate(HORIZONS_MIN):
        lo, hi = (mins - 1) * patch_steps, mins * patch_steps
        o = np.full(na, 3, np.int64)
        known = cur.copy()                                # last known state at or before this patch
        ground_known = xa[np.arange(na), last, F["on_ground"]] > 0
        if m.any():
            rows = np.flatnonzero(m)
            xm = xb[match[m]]
            hd = heard
            in_patch = hd[:, lo:hi].any(1)
            later = hd[:, hi:].any(1)
            upto = hd[:, :hi]
            seen = upto.any(1)
            j = hi - 1 - upto[:, ::-1].argmax(1)
            kn = xm[np.arange(len(rows)), j]
            known[rows[seen]] = kn[seen][:, S]
            ground_known[rows[seen]] = kn[seen, F["on_ground"]] > 0
            gr = xm[np.arange(len(rows)), lo + patch_steps - 1 - hd[:, lo:hi][:, ::-1].argmax(1), F["on_ground"]] > 0
            o[rows[in_patch]] = np.where(gr[in_patch], 1, 0)
            gap = rows[~in_patch & later]
            o[gap] = 3
            done = np.zeros(na, bool)
            done[rows[in_patch]] = True
            done[gap] = True
        else:
            done = np.zeros(na, bool)
        rest = ~done & has
        edge = geo.near_edge(known[:, 0], known[:, 1], known[:, 2])
        o[rest] = np.select([ground_known[rest], edge[rest]], [1, 2], 3)
        o[~has] = -1
        outcome[:, h] = o
    dr = dead_reckoning(cur, dt)
    true = np.zeros_like(dr)
    true[..., :2] = fut[..., :2] - cur[:, None, :2]
    true[..., 2] = fut[..., 2] - cur[:, None, 2]
    return {"fut_tokens": fut_tokens, "fut_has": m, "cur_state": cur.astype(np.float32), "cur_age_s": age_s.astype(np.float32),
            "fut_state": fut, "fut_dt_s": dt, "fut_ok": ok, "outcome": outcome, "fut_dr": dr.astype(np.float32),
            "fut_true": true.astype(np.float32)}
