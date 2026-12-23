"""Shards to training samples: K past windows and H future ones, padded, normalised, split by time."""
from __future__ import annotations

import json
from datetime import date

import numpy as np
import polars as pl
import torch
from torch.utils.data import Dataset

from skywatch import config
from skywatch.data import forecast, weather
from skywatch.data.window import CONTEXT, FEATURES, RAW_FEATURES, F

WX_RAW = ["wind_variable", "no_ceiling", "precip", "missing"]
APT_GEO = ["east_100km", "north_100km", "elev_kft", "runways_10"]


def days_in(cfg: config.Data, split: str) -> list[date]:
    a, b = cfg.split[split]
    return [d for d in sorted(date.fromisoformat(p.name) for p in (cfg.out_dir / "shards").glob("????-??-??")) if a <= d <= b]


def fit_stats(cfgs: config.Data | list[config.Data], max_days: int = 60) -> dict:
    """Mean and std per feature over valid steps of training days only (evenly spaced, at most max_days
    in all). With several regions: the ones trained on, sharing one stats.json, held-out ones excluded."""
    cfgs = [c for c in ([cfgs] if isinstance(cfgs, config.Data) else cfgs) if not c.held_out]
    days = [(c, d) for c in cfgs for d in days_in(c, "train")]
    if not days:
        return {"days": 0}         # the download runs newest first, so training days come last
    pick = [days[i] for i in np.unique(np.linspace(0, len(days) - 1, min(max_days, len(days))).astype(int))]
    n, s, s2, wx = 0, 0.0, 0.0, []
    for c, d in pick:
        x = np.load(c.out_dir / "shards" / str(d) / "tokens.npy").astype(np.float64)
        x = x[x[..., F["valid"]] > 0]
        n, s, s2 = n + len(x), s + x.sum(0), s2 + (x ** 2).sum(0)
        w = pl.read_parquet(c.out_dir / "shards" / str(d) / "windows.parquet")
        for j in range(len(c.region.airports)):
            v = w.select(f"wx_{j}_{f}" for f in weather.FIELDS).to_numpy()
            wx.append(v[v[:, weather.FIELDS.index("missing")] == 0])
    mean, std = s / n, np.sqrt(np.maximum(s2 / n - (s / n) ** 2, 1e-6))
    for f in RAW_FEATURES:
        mean[F[f]], std[F[f]] = 0.0, 1.0
    wx = np.concatenate(wx)
    wm, ws = wx.mean(0), np.maximum(wx.std(0), 1e-3)
    for f in WX_RAW:
        wm[weather.FIELDS.index(f)], ws[weather.FIELDS.index(f)] = 0.0, 1.0
    out = {"days": len(pick), "regions": sorted({c.region.name for c, _ in pick}), "features": FEATURES,
           "mean": mean.tolist(), "std": std.tolist(), "wx_fields": weather.FIELDS, "wx_mean": wm.tolist(), "wx_std": ws.tolist()}
    cfgs[0].stats_path.write_text(json.dumps(out, indent=1))
    return out


def airport_geometry(region: config.Region) -> tuple[np.ndarray, np.ndarray]:
    """[MAX_AIRPORTS, 4] where each airport is (east and north of the centre in 100 km, elevation in
    kft, runways / 10), and [MAX_AIRPORTS] true for the slots that hold one."""
    geo, have = np.zeros((config.MAX_AIRPORTS, len(APT_GEO)), np.float32), np.zeros(config.MAX_AIRPORTS, bool)
    for j, a in enumerate(region.airports):
        e, n = config.enu(a.lat, a.lon, *region.ref)
        geo[j], have[j] = (e / 1e5, n / 1e5, a.elev_ft / 1000, len(a.runways) / 2 / 10), True
    return geo, have


class WindowDataset(Dataset):
    """One item is K + H windows, 15 minutes apart, all inside one split.

    tokens [K+H, N, steps, features], mask [K+H, N] true where an aircraft is, category/airport/state
    [K+H, N], weather [K+H, MAX_AIRPORTS, fields] with apt_geo [K+H, MAX_AIRPORTS, 4] and apt_mask
    [K+H, MAX_AIRPORTS] for the airport slots, context [K+H, 5], and t0 of the last past window."""

    def __init__(self, cfg: config.Data, split: str, in_memory: bool = True, only: list[date] | None = None,
                 stride_s: int | None = None, patch_steps: int | None = None):
        self.cfg, w, s = cfg, cfg.window, cfg.sample
        stats = json.loads(cfg.stats_path.read_text())
        if stats["features"] != FEATURES or stats["wx_fields"] != weather.FIELDS:
            raise SystemExit("stats.json does not match the code; rerun python -m skywatch.preprocess")
        self.mean, self.std = (np.array(stats[k], np.float32) for k in ("mean", "std"))
        self.max_n = w.max_aircraft
        self.tokens, frames, metas, self.next_s, self.hexid = [], [], [], [], []
        for k, d in enumerate(d for d in days_in(cfg, split) if only is None or d in only):
            root = cfg.out_dir / "shards" / str(d)
            self.tokens.append(np.load(root / "tokens.npy", mmap_mode=None if in_memory else "r"))
            frames.append(pl.read_parquet(root / "windows.parquet").with_columns(shard=pl.lit(k)))
            metas.append(pl.read_parquet(root / "tokens.parquet", columns=["category", "airport", "state"]).to_numpy().astype(np.int64))
            self.hexid.append(pl.read_parquet(root / "tokens.parquet", columns=["hex"])["hex"]
                              .str.to_integer(base=16, strict=False).fill_null(-1).to_numpy())
            if (root / "next_s.npy").exists():
                self.next_s.append(np.load(root / "next_s.npy", mmap_mode=None if in_memory else "r"))
        if not frames:
            raise SystemExit(f"no shards in the {split} split")
        self.metas, self.windows = metas, pl.concat(frames)
        # Per-aircraft forecast targets (skywatch/data/forecast.py), when every shard has the next-report times.
        self.forecast = patch_steps is not None and len(self.next_s) == len(self.tokens)
        self.patch_steps, self.geo = patch_steps, forecast.Geometry(cfg)
        A = len(cfg.region.airports)
        wx = self.windows.select(f"wx_{j}_{f}" for j in range(A) for f in weather.FIELDS).to_numpy()
        wx = (wx.reshape(len(wx), A, -1) - np.array(stats["wx_mean"])) / np.array(stats["wx_std"])
        miss = weather.FIELDS.index("missing")
        wx = np.where(wx[..., miss:miss + 1] > 0, np.eye(wx.shape[-1])[miss], wx)
        # Empty slots read as a missing report, and the encoder masks them out.
        wx = np.concatenate([wx, np.broadcast_to(np.eye(wx.shape[-1])[miss], (len(wx), config.MAX_AIRPORTS - A, wx.shape[-1]))], 1)
        self.apt_geo, self.apt_mask = airport_geometry(cfg.region)
        self.weather, self.context = wx.astype(np.float32), self.windows.select(CONTEXT).to_numpy().astype(np.float32)
        self.shard, self.offset, self.n = (self.windows[c].to_numpy().astype(np.int64) for c in ("shard", "offset", "n_tokens"))

        self.t0 = self.windows["t0"].to_numpy()
        slot = (self.t0 // w.stride_s).astype(np.int64)
        row = np.full(slot.max() - slot.min() + 1, -1)
        ok = self.windows["usable"].to_numpy() & (self.n > 0)
        row[(slot - slot.min())[ok]] = np.flatnonzero(ok)
        hop = w.length_s // w.stride_s
        stride = (stride_s or (s.train_stride_s if split == "train" else s.eval_stride_s)) // w.stride_s
        first = np.arange(0, len(row) - hop * (s.context + s.horizons - 1))
        first = first[(first + slot.min()) % stride == 0]
        idx = row[first[:, None] + hop * np.arange(s.context + s.horizons)]
        self.samples = idx[(idx >= 0).all(1)]

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, i: int) -> dict[str, torch.Tensor]:
        rows, T = self.samples[i], len(self.samples[i])
        n = int(self.n[rows].max())
        x = np.zeros((T, n, self.cfg.window.steps, len(FEATURES)), np.float32)
        ids, mask = np.zeros((T, n, 3), np.int64), np.zeros((T, n), bool)
        for j, r in enumerate(rows):
            a, b, k = self.offset[r], self.offset[r] + self.n[r], self.shard[r]
            x[j, :b - a] = self.tokens[k][a:b]
            ids[j, :b - a], mask[j, :b - a] = self.metas[k][a:b], True
        extra = self.forecast_targets(rows, x) if self.forecast else {}
        ra = rows[self.cfg.sample.context - 1]
        hx = np.full(x.shape[1], -1, np.int64)
        hx[:self.n[ra]] = self.hexid[self.shard[ra]][self.offset[ra]:self.offset[ra] + self.n[ra]]
        extra["hexid"] = torch.from_numpy(hx)          # the last past window's aircraft, for joining evaluations
        valid = x[..., F["valid"]:F["valid"] + 1]
        x = (x - self.mean) / self.std * valid
        return extra | {"tokens": torch.from_numpy(x), "mask": torch.from_numpy(mask), "category": torch.from_numpy(ids[..., 0]),
                "airport": torch.from_numpy(ids[..., 1]), "state": torch.from_numpy(ids[..., 2]),
                "weather": torch.from_numpy(self.weather[rows]), "context": torch.from_numpy(self.context[rows]),
                "apt_geo": torch.from_numpy(self.apt_geo).expand(T, -1, -1), "apt_mask": torch.from_numpy(self.apt_mask).expand(T, -1),
                "t0": torch.tensor(self.t0[rows[self.cfg.sample.context - 1]], dtype=torch.float64)}

    def forecast_targets(self, rows: np.ndarray, x: np.ndarray) -> dict[str, torch.Tensor]:
        """Targets for the aircraft of the last past window, from the first future window; x is raw."""
        K = self.cfg.sample.context
        ra, rb = rows[K - 1], rows[K]
        na, nb = self.n[ra], self.n[rb]
        ka, kb, oa, ob = self.shard[ra], self.shard[rb], self.offset[ra], self.offset[rb]
        pos = {h: i for i, h in enumerate(self.hexid[kb][ob:ob + nb])}
        match = np.full(x.shape[1], -1)
        match[:na] = [pos.get(h, -1) for h in self.hexid[ka][oa:oa + na]]
        t = forecast.targets(x[K - 1], x[K, :nb], self.next_s[kb][ob:ob + nb], match, self.cfg.window.step_s,
                             self.patch_steps, self.geo)
        v = t["fut_tokens"][..., F["valid"]:F["valid"] + 1]
        t["fut_tokens"] = (t["fut_tokens"] - self.mean) / self.std * v
        return {k: torch.from_numpy(np.ascontiguousarray(a)) for k, a in t.items()}


# [K+H, N, ...] per window and aircraft, padded on axis 1 of an item.
PER_AIRCRAFT = ("tokens", "mask", "category", "airport", "state")
# [N, ...] per aircraft of the last past window (forecast targets and the join key), padded on axis 0 of an item.
PER_TARGET = ("hexid", "fut_tokens", "fut_has", "cur_state", "cur_age_s", "fut_state", "fut_dt_s", "fut_ok", "outcome", "fut_dr", "fut_true")


def pad32(n: int) -> int:
    return max(32, -(-int(n) // 32) * 32)


def pieces(b: dict[str, torch.Tensor], slots: int) -> list[tuple[dict[str, torch.Tensor], float]]:
    """A collated batch cut into pieces of at most `slots` samples x padded aircraft, in batch order
    (shuffled already, so each piece is a fair sample of it), each trimmed to its own busiest window.
    Returns (piece, share of the batch's samples)."""
    busiest = b["mask"].sum(-1).amax(-1).tolist()        # per sample, over its windows
    B, out, start = len(busiest), [], 0
    while start < B:
        end, width = start + 1, pad32(busiest[start])
        while end < B and (end + 1 - start) * max(width, pad32(busiest[end])) <= slots:
            width = max(width, pad32(busiest[end]))
            end += 1
        out.append(({k: (v[start:end, :, :width] if k in PER_AIRCRAFT else v[start:end, :width] if k in PER_TARGET else v[start:end])
                     for k, v in b.items()}, (end - start) / B))
        start = end
    return out


def collate(items: list[dict]) -> dict[str, torch.Tensor]:
    """Pad to the busiest window in the batch, rounded up to 32 so torch.compile sees few shapes."""
    n = -(-max(i["mask"].shape[1] for i in items) // 32) * 32
    out = {}
    for k in items[0]:
        if k in PER_TARGET:
            first = items[0][k]
            b = first.new_full((len(items), n, *first.shape[1:]), -1 if k in ("outcome", "hexid") else 0)
            for j, it in enumerate(items):
                b[j, :it[k].shape[0]] = it[k]
            out[k] = b
        elif k in PER_AIRCRAFT:
            first = items[0][k]
            b = first.new_zeros((len(items), first.shape[0], n, *first.shape[2:]))
            for j, it in enumerate(items):
                b[j, :, :it[k].shape[1]] = it[k]
            out[k] = b
        else:
            out[k] = torch.stack([i[k] for i in items])
    return out


class RegionSet(Dataset):
    """Several regions' samples as one data set. `parts` keeps each region's WindowDataset, for scoring
    them one by one; regions with no days in the split are left out."""

    def __init__(self, cfgs: list[config.Data], split: str, **kw):
        self.parts = [WindowDataset(c, split, **kw) for c in cfgs if days_in(c, split)]
        if not self.parts:
            raise SystemExit(f"no region has shards in the {split} split")
        self.cfg = self.parts[0].cfg               # the settings they share (window, sample)
        self.start = np.cumsum([0] + [len(p) for p in self.parts])
        # One stats.json for every region, so one feature scale (the state targets' Norm reads it).
        self.mean, self.std, self.patch_steps = self.parts[0].mean, self.parts[0].std, self.parts[0].patch_steps
        # Per-aircraft forecast targets only when every region's shards have them.
        self.forecast = all(p.forecast for p in self.parts)

    @classmethod
    def of(cls, parts: list[WindowDataset]) -> "RegionSet":
        """A RegionSet of WindowDatasets already made (each may hold its own days)."""
        r = cls.__new__(cls)
        r.parts, r.cfg = parts, parts[0].cfg
        r.start = np.cumsum([0] + [len(p) for p in parts])
        r.mean, r.std, r.patch_steps = parts[0].mean, parts[0].std, parts[0].patch_steps
        r.forecast = all(p.forecast for p in parts)
        return r

    def __len__(self) -> int:
        return int(self.start[-1])

    def __getitem__(self, i: int) -> dict[str, torch.Tensor]:
        k = int(np.searchsorted(self.start, i, side="right")) - 1
        return self.parts[k][i - int(self.start[k])]

    def regions(self) -> np.ndarray:
        """[samples] the region name of each sample, in order."""
        return np.concatenate([np.full(len(p), p.cfg.region.name) for p in self.parts])
