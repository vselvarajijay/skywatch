"""METARs for every airport in the region, as fixed-size vectors that use only past observations."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from skywatch.config import Region

FIELDS = ["wind_u_kt", "wind_v_kt", "wind_kt", "gust_kt", "wind_variable", "vis_sm", "ceiling_kft", "no_ceiling",
          "temp_c", "spread_c", "altimeter_inhg", "category", "precip", "age_h", "missing"]
CATEGORY = {"VFR": 0, "MVFR": 1, "IFR": 2, "LIFR": 3}
MAX_AGE_S = 3 * 3600
NO_CEILING_KFT = 12.0      # ASOS ceilometers stop at 12,000 ft


def load(raw_dir: Path, region: Region) -> dict[str, list[dict]]:
    """Observations per airport, merged over every METAR file present."""
    out = {}
    for a in region.airports:
        obs: dict[float, dict] = {}
        for f in sorted(raw_dir.glob(f"{a.icao}_*_metar.json")):
            obs.update({m["time"]: m for m in json.loads(f.read_text())})
        if not obs:
            raise SystemExit(f"no METAR file for {a.icao} in {raw_dir}")
        out[a.icao] = [obs[t] for t in sorted(obs)]
    return out


def vector(m: dict | None, at: float) -> np.ndarray:
    v = dict.fromkeys(FIELDS, 0.0)
    if m is None or at - m["time"] > MAX_AGE_S:
        v["missing"] = 1.0
        return np.array([v[f] for f in FIELDS], np.float32)
    kt = float(m["wind_kt"] or 0)
    if m["wind_dir"] is not None:         # components of where the wind comes FROM
        r = np.radians(m["wind_dir"])
        v["wind_u_kt"], v["wind_v_kt"] = kt * np.sin(r), kt * np.cos(r)
    v["wind_kt"], v["gust_kt"] = kt, float(m["gust_kt"] or kt)
    v["wind_variable"] = float(m["wind_variable"])
    v["vis_sm"] = min(10.0, 10.0 if m["vis_sm"] is None else m["vis_sm"])
    v["no_ceiling"] = float(m["ceiling_ft"] is None)
    v["ceiling_kft"] = NO_CEILING_KFT if m["ceiling_ft"] is None else min(NO_CEILING_KFT, m["ceiling_ft"] / 1000)
    v["temp_c"] = 15.0 if m["temp_c"] is None else m["temp_c"]
    v["spread_c"] = 5.0 if m["temp_c"] is None or m["dewpoint_c"] is None else m["temp_c"] - m["dewpoint_c"]
    v["altimeter_inhg"] = m["altimeter_inhg"] or 29.92
    v["category"] = CATEGORY[m["category"]]
    v["precip"] = float(any(p in w for w in m["weather"] for p in ("RA", "DZ", "SN", "TS")))
    v["age_h"] = (at - m["time"]) / 3600
    return np.array([v[f] for f in FIELDS], np.float32)


def latest(obs: list[dict], at: np.ndarray) -> np.ndarray:
    """[len(at), fields]: the last observation at or before each time, never a later one."""
    i = np.searchsorted([m["time"] for m in obs], at, side="right") - 1
    return np.stack([vector(obs[k] if k >= 0 else None, t) for k, t in zip(i, at)])


def altimeter(obs: list[dict], at: np.ndarray) -> np.ndarray:
    t = np.array([m["time"] for m in obs if m["altimeter_inhg"]])
    a = np.array([m["altimeter_inhg"] for m in obs if m["altimeter_inhg"]])
    return np.interp(at, t, a)
