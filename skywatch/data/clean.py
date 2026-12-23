"""One raw day of ADS-B to clean points: plausible, sea-level altitudes, split at long gaps."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import polars as pl

from skywatch.config import NM_M, Clean, Region, enu
from skywatch.data import weather

KT = NM_M / 3600
CATEGORIES = ["unknown", "A1", "A2", "A3", "A4", "A5", "A6", "A7", "other"]   # A1 light ... A5 heavy, A7 rotorcraft
GROUND_VEHICLES = ["SERV", "GND", "TWR"]
RAW = {"time_utc": pl.String, "hex": pl.String, "type": pl.String, "flight": pl.String, "lat": pl.Float64,
       "lon": pl.Float64, "alt_baro_ft": pl.Float32, "on_ground": pl.Int8, "gs_kt": pl.Float32, "track_deg": pl.Float32,
       "vrate_fpm": pl.Float32, "alt_geom_ft": pl.Float32, "detail": pl.String}


def read_raw(path: Path | pl.DataFrame) -> pl.DataFrame:
    """A per-airport file, or rows already read with the same columns."""
    df = path if isinstance(path, pl.DataFrame) else pl.read_csv(path, columns=list(RAW), schema_overrides=RAW)
    df = df.with_columns(
        t=pl.col("time_utc").str.to_datetime("%Y-%m-%dT%H:%M:%S%.fZ", time_unit="ms").dt.epoch("ms") / 1000.0,
        category=pl.col("detail").str.extract(r'"category":"(\w\d)"'))
    # The category is a property of the airframe; it is only sent now and then.
    known = df.drop_nulls("category").group_by("hex").agg(pl.col("category").mode().sort().first())
    return df.drop("time_utc", "detail", "category").join(known, on="hex", how="left")


def spikes(hex_id: np.ndarray, t: np.ndarray, x: np.ndarray, y: np.ndarray, alt: np.ndarray, c: Clean) -> np.ndarray:
    """Points that cannot be reached from the one before, nor lead to the one after."""
    if len(t) == 0:                     # a day with nothing left after the earlier rules
        return np.zeros(0, bool)
    dt = np.diff(t)
    far = np.hypot(np.diff(x), np.diff(y)) > c.max_gs_kt * KT * dt + c.jump_slack_m
    steep = np.abs(np.diff(alt)) > c.max_vrate_fpm / 60 * dt + 500      # false where altitude is missing
    bad = (far | steep) & (np.diff(hex_id) == 0)
    return np.r_[False, bad] & np.r_[bad, False]


def segments(hex_id: np.ndarray, t: np.ndarray, x: np.ndarray, y: np.ndarray, c: Clean) -> np.ndarray:
    """Segment number per point: a new one per aircraft, after a long gap, or at a jump that stayed."""
    if len(t) == 0:
        return np.zeros(0, np.int64)
    dt = np.diff(t)
    jump = np.hypot(np.diff(x), np.diff(y)) > c.max_gs_kt * KT * dt + c.jump_slack_m
    return np.cumsum(np.r_[True, (np.diff(hex_id) != 0) | (dt > c.max_gap_s) | jump]) - 1


def sea_level(baro: np.ndarray, geom: np.ndarray, altimeter_inhg: np.ndarray, geoid_ft: float) -> tuple[np.ndarray, np.ndarray]:
    """(altitude ft MSL, used_geometric). ADS-B sends pressure altitude, hundreds of feet off on most
    days, so correct it with the local altimeter setting; fall back to GPS height."""
    msl = baro + (altimeter_inhg - 29.92) * 1000
    use_geom = np.isnan(msl) & ~np.isnan(geom)
    return np.where(use_geom, geom + geoid_ft, msl), use_geom


def geoid(baro: np.ndarray, gps: np.ndarray, altimeter_inhg: np.ndarray, ground: np.ndarray, elev_ft: float) -> float:
    """Feet to add to GPS height to get sea level, estimated as the median gap between corrected pressure
    altitude and GPS height just above the field, where the altimeter correction holds best (higher up,
    a cold day adds a hundred feet). Only reports that lack a pressure altitude use it: almost none."""
    msl = baro + (altimeter_inhg - 29.92) * 1000
    low = ~ground & (msl > elev_ft + 100) & (msl < elev_ft + 1000) & ~np.isnan(gps)
    if low.sum() < 1000:
        return 0.0
    return float(np.median(msl[low] - gps[low]))


def clean_day(path: Path | pl.DataFrame, region: Region, c: Clean, metars: dict[str, list[dict]]) -> tuple[pl.DataFrame, dict]:
    """Clean points of one file, and how many rows each rule removed."""
    df = read_raw(path)
    n = {"raw": len(df)}

    def keep(expr: pl.Expr, why: str) -> None:
        nonlocal df
        before = len(df)
        df = df.filter(expr.fill_null(True))
        n[why] = before - len(df)

    keep(~(pl.col("type").is_in(GROUND_VEHICLES) | pl.col("category").str.starts_with("C")), "ground_vehicle")
    if c.drop_non_icao:
        keep(~pl.col("hex").str.starts_with("~"), "non_icao")
    if region.bbox is not None:
        b = region.bbox
        keep(pl.col("lat").is_between(*b["lat"]) & pl.col("lon").is_between(*b["lon"]), "outside_box")
    else:
        e, nn = enu(df["lat"].to_numpy(), df["lon"].to_numpy(), *region.ref)
        df = df.with_columns(_ok=pl.Series(np.hypot(e, nn) <= region.radius_nm * NM_M))
        keep(pl.col("_ok"), "outside_box")
        df = df.drop("_ok")
    keep(pl.col("gs_kt") <= c.max_gs_kt, "too_fast")
    keep(pl.col("vrate_fpm").abs() <= c.max_vrate_fpm, "too_steep")
    before = len(df)
    df = df.sort("hex", "t").unique(["hex", "t"], keep="first", maintain_order=True)
    n["duplicate"] = before - len(df)

    t, lat, lon = (df[k].to_numpy() for k in ("t", "lat", "lon"))
    ground = df["on_ground"].to_numpy() == 1
    baro, gps = df["alt_baro_ft"].to_numpy().astype(float), df["alt_geom_ft"].to_numpy().astype(float)
    setting = weather.altimeter(metars[region.airports[0].icao], t)
    n["geoid_ft"] = region.geoid_ft if region.geoid_ft is not None else geoid(baro, gps, setting, ground, region.airports[0].elev_ft)
    alt, geom = sea_level(baro, gps, setting, n["geoid_ft"])
    dist = np.stack([np.hypot(*enu(lat, lon, a.lat, a.lon)) for a in region.airports]) / NM_M
    near = dist.argmin(0)
    elev = np.array([a.elev_ft for a in region.airports])[near]
    at_airport = dist.min(0) <= c.ground_radius_nm
    # Light aircraft without a weight-on-wheels switch report airborne while taxiing.
    rotor = df["category"].fill_null("").to_numpy() == "A7"
    gs = df["gs_kt"].to_numpy()
    ground |= at_airport & (alt - elev < 150) & (np.nan_to_num(gs, nan=99) < 35) & ~rotor
    alt = np.where(ground, elev, alt)
    df = df.with_columns(alt=pl.Series(alt).cast(pl.Float32).fill_nan(None), alt_geometric=pl.Series(geom & ~ground),
                         ground=pl.Series(ground), x=pl.Series(enu(lat, lon, *region.ref)[0]),
                         y=pl.Series(enu(lat, lon, *region.ref)[1]), _ok=pl.Series(~ground | at_airport))
    keep(pl.col("_ok"), "ground_elsewhere")
    keep(pl.col("alt") <= region.max_alt_ft, "too_high")

    def arrays():
        return (df["hex"].rle_id().to_numpy(), df["t"].to_numpy(), df["x"].to_numpy(), df["y"].to_numpy())
    h, t, x, y = arrays()
    df = df.with_columns(_ok=pl.Series(~spikes(h, t, x, y, df["alt"].to_numpy().astype(float), c)))
    keep(pl.col("_ok"), "spike")
    h, t, x, y = arrays()
    df = df.with_columns(seg=pl.Series(segments(h, t, x, y, c)))
    # Altitude and track are sometimes absent: carry the last one forward, never a later one backward.
    df = df.with_columns(pl.col("alt", "track_deg", "gs_kt").forward_fill().over("seg"))
    keep(pl.col("alt").is_not_null(), "no_altitude")
    n["kept"] = len(df)
    df = df.with_columns(category=pl.when(pl.col("category").is_null()).then(pl.lit("unknown"))
                         .when(pl.col("category").is_in(CATEGORIES)).then("category").otherwise(pl.lit("other")))
    return df.select("hex", "flight", "type", "category", "t", "x", "y", "alt", "alt_geometric", "ground",
                     gs=pl.col("gs_kt").fill_null(0.0), track="track_deg", vrate=pl.col("vrate_fpm").fill_null(0.0)), n
