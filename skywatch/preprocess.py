"""Raw ADS-B days to shards (the model's input). Safe to rerun at any time, including while days are still arriving:
finished days are skipped, and a day is redone once a neighbouring day it lacked has landed.

    python -m skywatch.preprocess my_data.yaml --workers 4

The raw folder holds one file per airport and day, <file_prefix>_<YYYY-MM-DD>_adsb.csv.gz, and the METARs of
every airport of the region, <ICAO>_*_metar.json (see examples/data_sea.yaml). By default the released
model's normalisation (normalisation.json, downloaded from the Hugging Face Hub) is copied to the output
folder's stats.json; --fit-stats refits it from the config's own training days instead, which a released model
must not use. Relative paths in the data config are read from the folder you run the command in.
"""
from __future__ import annotations

import argparse
import json
import multiprocessing
import os
import shutil
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

os.environ.setdefault("POLARS_MAX_THREADS", "2")
import numpy as np
import polars as pl

from skywatch import config
from skywatch.data import clean, dataset, weather, window

PAD_S = 2 * 3600.0


def raw_days(cfg: config.Data) -> dict[date, Path]:
    pre = cfg.region.file_prefix
    return {date.fromisoformat(p.name[len(pre) + 1:len(pre) + 11]): p for p in sorted(cfg.raw_dir.glob(f"{pre}_*_adsb.csv.gz"))}


def epoch(d: date) -> float:
    return datetime(d.year, d.month, d.day, tzinfo=timezone.utc).timestamp()


def clean_one(cfg: config.Data, day: date, path: Path) -> dict:
    out = cfg.out_dir / "clean" / f"{day}.parquet"
    df, n = clean.clean_day(path, cfg.region, cfg.clean, weather.load(cfg.raw_dir, cfg.region))
    df.write_parquet(out.with_suffix(".part"))
    out.with_suffix(".json").write_text(json.dumps(n))
    out.with_suffix(".part").rename(out)
    return {"day": day, **n}


def build_one(cfg: config.Data, day: date, neighbours: list[bool]) -> dict:
    start = epoch(day)
    parts = [pl.scan_parquet(cfg.out_dir / "clean" / f"{day + timedelta(days=k)}.parquet")
             for k, have in zip((-1, 0, 1), [neighbours[0], True, neighbours[1]]) if have]
    df = pl.concat(parts).filter(pl.col("t").is_between(start - PAD_S, start + 86400 + PAD_S, closed="left")).collect().sort("hex", "t")
    t_begin = start - PAD_S if neighbours[0] else start
    t_end = start + 86400 + (PAD_S if neighbours[1] else 0)
    tokens, meta, windows, events, nxt = window.build(df, cfg.region, cfg.window, weather.load(cfg.raw_dir, cfg.region),
                                                      start, t_begin, t_end, cfg.clean.max_gap_s, with_next=True)
    out = cfg.out_dir / "shards" / str(day)
    tmp = out.with_name(out.name + ".part")
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    np.save(tmp / "tokens.npy", tokens)
    np.save(tmp / "next_s.npy", nxt)
    meta.write_parquet(tmp / "tokens.parquet")
    windows.write_parquet(tmp / "windows.parquet")
    events.write_parquet(tmp / "events.parquet")
    (tmp / "shard.json").write_text(json.dumps({"neighbours": neighbours}))
    shutil.rmtree(out, ignore_errors=True)
    tmp.rename(out)
    return {"day": day, "tokens": len(tokens), "usable": int(windows["usable"].sum()), "events": len(events)}


def run(name: str, fn, jobs: list[tuple], workers: int) -> None:
    t0, failed = time.time(), []
    # spawn, not fork: a fork after polars has run in this process can hang its workers.
    with ProcessPoolExecutor(workers, mp_context=multiprocessing.get_context("spawn")) as ex:
        futs = {ex.submit(fn, *j): j[1] for j in jobs}
        for i, f in enumerate(as_completed(futs), 1):
            try:
                r = f.result()
                if i % 20 == 0 or i == len(jobs):
                    print(f"{name} {i}/{len(jobs)} ({time.time() - t0:.0f} s): {r}", flush=True)
            except Exception as e:
                failed.append(futs[f])
                print(f"{name} {futs[f]} FAILED: {e!r}", flush=True)
    if failed:
        raise SystemExit(f"{name}: {len(failed)} days failed: {failed}")


def prepare(cfg: config.Data, workers: int, limit: int | None) -> int:
    """Clean and window one region's days. Returns how many days it has."""
    (cfg.out_dir / "clean").mkdir(parents=True, exist_ok=True)
    mark = cfg.out_dir / "config.json"
    if mark.exists() and json.loads(mark.read_text()) != config.fingerprint(cfg):
        raise SystemExit(f"{cfg.out_dir} was built with different settings; use another out_dir or delete it")
    mark.write_text(json.dumps(config.fingerprint(cfg), indent=1))

    # Only days the config names, so a run's data set stays fixed while the download adds more.
    days = {d: p for d, p in raw_days(cfg).items() if cfg.split["train"][0] <= d <= cfg.split["test"][1]}
    if limit:
        days = dict(sorted(days.items())[-limit:])
    run(f"{cfg.region.name} clean", clean_one, [(cfg, d, p) for d, p in days.items()
                                               if not (cfg.out_dir / "clean" / f"{d}.parquet").exists()], workers)
    jobs = []
    for d in days:
        # A day with nothing left after cleaning has no windows.
        if pl.scan_parquet(cfg.out_dir / "clean" / f"{d}.parquet").select(pl.len()).collect().item() == 0:
            print(f"{cfg.region.name} {d}: no points after cleaning; no shard", flush=True)
            continue
        nb = [d + timedelta(days=k) in days for k in (-1, 1)]
        s = cfg.out_dir / "shards" / str(d) / "shard.json"
        if not s.exists() or json.loads(s.read_text())["neighbours"] != nb:
            jobs.append((cfg, d, nb))
    run(f"{cfg.region.name} window", build_one, jobs, workers)
    return len(days)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("config")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--limit", type=int, help="only the newest N days of each region")
    ap.add_argument("--regions", help="comma-separated: only these regions of a multi-region config (stats are not refitted)")
    ap.add_argument("--stats", help="normalisation to copy to the output's stats.json (default: the released model's, "
                                    "from the Hugging Face Hub)")
    ap.add_argument("--fit-stats", action="store_true", help="refit the normalisation from the training days instead")
    a = ap.parse_args()
    cfgs = config.load_set(a.config)
    if a.regions:
        cfgs = [c for c in cfgs if c.region.name in a.regions.split(",")]
    n = {c.region.name: prepare(c, a.workers, a.limit) for c in cfgs}
    if not a.fit_stats:
        if a.stats is None:
            from skywatch import hub
            a.stats = str(hub.download_model() / "normalisation.json")
        stats_path = cfgs[0].stats_path
        stats_path.write_text(Path(a.stats).read_text())
        print(f"days ready: {n}; normalisation: the released model's, copied from {a.stats} to {stats_path}")
        return
    if a.regions and len(config.load_set(a.config)) > 1:
        print(f"days ready: {n}; normalisation not refitted (--regions)")
        return
    stats = dataset.fit_stats(cfgs)
    print(f"days ready: {n}; normalisation fitted on {stats['days']} training days of {len(stats.get('regions', []))} regions")


if __name__ == "__main__":
    main()
