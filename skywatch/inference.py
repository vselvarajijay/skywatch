"""Small inference API for the released Skywatch model.

    from skywatch import inference as sw
    model = sw.load(device="cpu")       # downloads the weights from the Hugging Face Hub; or load("path/to/Airspace-JEPA")
    ds = sw.dataset(model, "sea", "path/to/prepared/sea", days=[date(2026, 12, 1)])
    batch = sw.collate([ds[0], ds[1]])
    sw.embed_windows(model, batch); sw.aircraft_embeddings(model, batch); sw.own_forecasts(model, batch)

A batch is what skywatch.data.dataset.collate makes from WindowDataset items: K = 8 past windows (and,
optionally, H = 4 future ones) of 15 minutes, 15 minutes apart, for one region. Shapes below use B samples,
N padded aircraft slots, M = the real aircraft of the last past window (batch["mask"][:, K - 1]), in
row-major (sample, slot) order.

Coordinates: x_km / y_km are kilometres east / north of the region's reference point (its first airport),
equirectangular (config.enu); altitudes are sea-level altitudes in thousands of feet.
"""
from __future__ import annotations

import json
import math
import tempfile
from datetime import date
from pathlib import Path

import numpy as np
import torch

from skywatch import config
from skywatch.data.dataset import WindowDataset, collate  # noqa: F401  (re-exported)
from skywatch.data.forecast import HORIZONS_MIN, KT_KM_S, OUTCOMES, S as STATE_COLS, STATE
from skywatch.data.window import F
from skywatch.model.jepa import JEPA, load_weights, windows

REGION_FILES = ("configs/regions_extra.yaml",)


def load(path: str | Path | None = None, device: str | torch.device = "cpu") -> JEPA:
    """The model, in eval mode on `device`. path: a folder with model.safetensors, config.json and
    normalisation.json; None downloads them from the Hugging Face Hub (skywatch.hub). The release settings are
    attached as model.release (dict: config, stats)."""
    from safetensors.torch import load_file
    if path is None:
        from skywatch import hub
        path = hub.download_model()
    path = Path(path)
    cfg = json.loads((path / "config.json").read_text())
    a = cfg["model_args"]
    model = JEPA(cfg["model"], a["steps"], a["airports"], a["context"], a["horizons"])
    load_weights(model, load_file(str(path / "model.safetensors"), device="cpu"))
    model.eval().to(device)
    stats = json.loads((path / "normalisation.json").read_text())
    model.release = {"config": cfg, "stats": stats, "path": path}
    return model


def region(name: str) -> config.Region:
    """A region of the shipped region files (skywatch/configs: regions.yaml, regions_us.yaml, regions_extra.yaml).
    For a new airport, add it to configs/airports.yaml and a region to configs/regions_us.yaml, or build a
    config.Region yourself."""
    return config.load_region(name, REGION_FILES)


_STATS_DIR: dict[str, Path] = {}


def data_config(model: JEPA, reg: str | config.Region, region_dir: str | Path,
                split: dict[str, tuple[date, date]] | None = None) -> config.Data:
    """A config.Data for prepared shards in region_dir (<region_dir>/shards/<day>/...), with the window and
    sample settings the model was trained with and its own normalisation (never the folder's stats.json).
    split: name -> (first day, last day); the training split plus "all" (every day) by default."""
    c = model.release["config"]
    reg = region(reg) if isinstance(reg, str) else reg
    key = str(model.release["path"])
    if key not in _STATS_DIR:          # WindowDataset reads <stats_dir>/stats.json: point it at the release's
        d = Path(tempfile.mkdtemp(prefix="skywatch_stats_"))
        (d / "stats.json").write_text(json.dumps(model.release["stats"]))
        _STATS_DIR[key] = d
    sp = split or {k: (date.fromisoformat(a), date.fromisoformat(b)) for k, (a, b) in c["split"].items()}
    sp = {**sp, "all": (date.min, date.max)}
    w = {k: v for k, v in c["window"].items() if k != "steps"}
    return config.Data(region=reg, raw_dir=Path(region_dir), out_dir=Path(region_dir), clean=config.Clean(**c["clean"]),
                       window=config.Window(**w), sample=config.Sample(**c["sample"]), split=sp,
                       stats_dir=_STATS_DIR[key])


def dataset(model: JEPA, reg: str | config.Region, region_dir: str | Path, split: str = "all",
            days: list[date] | None = None, stride_s: int | None = None, forecast_targets: bool = True,
            in_memory: bool = False) -> WindowDataset:
    """WindowDataset over prepared shards. forecast_targets adds the per-aircraft truth (fut_*, cur_*, outcome)
    the training loss used, when the shards have next_s.npy; samples then also need the H future windows."""
    cfg = data_config(model, reg, region_dir)
    ps = model.release["config"]["patch_steps"] if forecast_targets else None
    return WindowDataset(cfg, split, in_memory=in_memory, only=days, stride_s=stride_s or cfg.sample.eval_stride_s,
                         patch_steps=ps)


def _to(model: JEPA, b: dict) -> dict:
    dev = next(model.parameters()).device
    return {k: v.to(dev) for k, v in b.items() if isinstance(v, torch.Tensor) and k != "t0"}


def _autocast(model: JEPA, bf16: bool):
    dev = next(model.parameters()).device
    return torch.autocast(dev.type, torch.bfloat16, enabled=bf16)


@torch.no_grad()
def embed_windows(model: JEPA, batch: dict, bf16: bool = False) -> dict[str, torch.Tensor]:
    """Window-level embeddings (JEPA.embed), float32 on the model's device. With T windows in the batch
    (T >= K = 8):
      window         [B, T, 384]  target (EMA) encoder, mean of each window's 4 summary tokens
      window_normed  [B, T, 384]  the same after LayerNorm per summary token (the training targets' scale)
      context        [B, 384]     context encoder over the K past windows (online encoder), mean of the last
                                  past window's 4 summary slots
      predicted      [B, H, 384]  predictor's guess of the H = 4 future windows' embeddings (15, 30, 45, 60 min
                                  ahead of the last past window), mean over the 4 summary slots, in the scale of
                                  window_normed (it was trained against LayerNorm-ed targets)"""
    b = _to(model, batch)
    with _autocast(model, bf16):
        return model.embed(b)


@torch.no_grad()
def aircraft_embeddings(model: JEPA, batch: dict, window: int | None = None, bf16: bool = False) -> dict[str, torch.Tensor]:
    """Per-aircraft embeddings for one window (default the last past window, K - 1), as used in the model's
    evaluation: the target encoder's set-transformer output token for each
    aircraft, after it has attended to every other aircraft and the weather of that window.
      tokens     [B, N, 384]  padded; zero-information rows where mask is false
      mask       [B, N]       true for real aircraft
      embedding  [M, 384]     tokens[mask]
      patch      [M, 192]     the aircraft's latest valid 1-minute patch token (tokenizer, before the set transformer)
      index      [M, 2]       (sample, slot) of each row
      hexid      [M]          ICAO address as an integer (-1 unknown), when the batch has it (last past window only)"""
    K = model.K
    j = K - 1 if window is None else window
    b = _to(model, batch)
    w = {k: b[k][:, j] for k in ("tokens", "mask", "state", "airport", "category", "weather", "apt_geo", "apt_mask")}
    enc = model.target
    with _autocast(model, bf16):
        tok, ph, pv = enc.tokenize_patches(w)
        _, air = enc(tok, w["mask"], w["weather"], w["apt_geo"], w["apt_mask"])
        last = pv.shape[-1] - 1 - pv.flip(-1).to(torch.uint8).argmax(-1)
        lp = ph.gather(2, last[..., None, None].expand(-1, -1, 1, ph.shape[-1]))[:, :, 0]
    m = w["mask"]
    out = {"tokens": air.float(), "mask": m, "embedding": air[m].float(), "patch": lp[m].float(), "index": m.nonzero()}
    if "hexid" in b and j == K - 1:
        out["hexid"] = b["hexid"][m]
    return out


def _stats(model: JEPA, dev) -> tuple[torch.Tensor, torch.Tensor]:
    s = model.release["stats"]
    return (torch.tensor(s["mean"], dtype=torch.float32, device=dev), torch.tensor(s["std"], dtype=torch.float32, device=dev))


def current_state(model: JEPA, batch: dict) -> dict[str, torch.Tensor]:
    """Each aircraft's last report of the last past window, from the batch's (normalised) tokens.
      state [M, 7] raw, columns config.json forecast.state: x_km, y_km, alt_kft, gs_kt, vrate_kfpm, sin_track, cos_track
      age_s [M]    seconds from that report's step to the cutoff (end of the last past window)"""
    K, step_s = model.K, model.release["config"]["window"]["step_s"]
    b = _to(model, batch)
    mean, std = _stats(model, b["tokens"].device)
    x = b["tokens"][:, K - 1][b["mask"][:, K - 1]]               # [M, L, F]
    L = x.shape[1]
    v = x[..., F["valid"]] > 0
    last = L - 1 - v.flip(1).to(torch.uint8).argmax(1)
    raw = x[torch.arange(len(x), device=x.device), last] * std + mean
    return {"state": raw[:, STATE_COLS], "age_s": (L - last).float() * step_s}


@torch.no_grad()
def own_forecasts(model: JEPA, batch: dict, bf16: bool = False) -> dict:
    """The model's own physical heads for every aircraft of the last past window , read
    from its per-aircraft forecaster. Inputs: only the last past window (K - 1) of the batch.

    Position and altitude heads predict a correction to dead reckoning (straight on at the last reported ground
    speed, track and climb rate), in units of a per-horizon scale (config.json forecast.dr_scale_km / _kft).
    Here they are turned back into physical units, for a target time of cutoff + lead_s, lead_s = minutes * 60 -
    step_s (the last 10 s step of each horizon's 1-minute patch, which is what the targets were in training):

      horizons_min   [5]            1, 2, 5, 10, 15
      lead_s         [5]            seconds after the cutoff each horizon's target step is at
      current        [M, 7]         last reported state (see current_state), age_s [M]
      fresh          [M]            age_s <= 60: the position heads were only trained on such aircraft
      dead_reckoning [M, 5, 3]      displacement east km, north km, altitude kft from the last report
      displacement   [M, 5, 3]      the model's: dead_reckoning + correction * scale
      position       [M, 5, 3]      x_km, y_km (east/north of the region reference), alt_kft (sea level)
      gs_kt, vrate_kfpm [M, 5]      predicted ground speed (kt) and climb rate (1000 ft/min) at each horizon
      track_deg      [M, 5]         predicted track, degrees from north, from the predicted sin/cos
      mixture        dict for 5, 10, 15 min ([M, 3, 5] components): mean [M, 3, 5, 2] x_km, y_km,
                     sigma_km [M, 3, 5] (isotropic), weight [M, 3, 5] (softmax); horizons_min [3]
      outcome        [M, 5, 4]      probabilities of OUTCOMES (airborne in the area, on the ground, left the area,
                                    lost coverage) at each horizon
      state_now      [M, 7]         the state head: state at the cutoff from the context tokens, raw units as current
      raw            dict of the heads' outputs before any conversion: future_state [M, 5, 7] (corrections
                     scaled by dr_scale for the first 3, then (gs, vrate) normalised by normalisation.json mean/std,
                     sin, cos), mixture [M, 3, 20] (per component: mean x, mean y in dr_scale_km units, log sigma,
                     logit), outcome [M, 5, 4] logits, state [M, 7] normalised, forecast_tokens [M, 5, 192]
                     (predicted target-encoder patch tokens, LayerNorm-ed scale)
      index          [M, 2]         (sample, slot); hexid [M] when the batch has it"""
    cfg = model.release["config"]
    K, step_s = model.K, cfg["window"]["step_s"]
    b = _to(model, batch)
    dev = b["tokens"].device
    w = windows(b, slice(K - 1, K))
    with _autocast(model, bf16):
        tok, patches, pvalid = model.online.tokenize_patches(w)
        summary, air = model.online(tok, w["mask"], w["weather"], w["apt_geo"], w["apt_mask"])
        sel = w["mask"]
        bi = sel.nonzero()[:, 0]
        ph, pv, at = patches[sel], pvalid[sel], air[sel]
        state = model.heads.state(torch.cat([model.online.tokenizer.latest(ph, pv), at], -1)).float()
        fc, hid = model.forecaster(ph, pv, at, summary[bi])
        fut = model.heads.future(hid).float()
        mh = model.heads.mixture_horizons
        mix = model.heads.mixture(hid[:, mh]).float()
        outc = model.heads.outcome(hid).float()

    mean, std = _stats(model, dev)
    smean, sstd = mean[STATE_COLS].clone(), std[STATE_COLS].clone()
    smean[5:], sstd[5:] = 0.0, 1.0                              # sin, cos raw (as the training loss's Norm)
    cur = current_state(model, batch)
    c, age = cur["state"], cur["age_s"]
    fc_cfg = cfg["forecast"]
    hz = torch.tensor(HORIZONS_MIN, dtype=torch.float32, device=dev)
    lead = hz * 60 - step_s
    dt = age[:, None] + lead[None]                               # [M, 5] seconds from the last report
    v = c[:, 3:4] * KT_KM_S * dt
    dr = torch.stack([v * c[:, 5:6], v * c[:, 6:7], c[:, 4:5] / 60 * dt], -1)
    km = torch.tensor(fc_cfg["dr_scale_km"], device=dev)
    kft = torch.tensor(fc_cfg["dr_scale_kft"], device=dev)
    scale = torch.stack([km, km, kft], -1)                        # [5, 3]
    disp = dr + fut[..., :3] * scale
    rest = fut[..., 3:] * sstd[3:] + smean[3:]
    p = mix.unflatten(-1, (-1, 4))
    ms = km[mh][None, :, None]                                    # [1, 3, 1]
    mix_mean = c[:, None, None, :2] + dr[:, mh, None, :2] + p[..., :2] * ms[..., None]
    out = {
        "horizons_min": list(HORIZONS_MIN), "lead_s": lead, "current": c, "age_s": age, "fresh": age <= fc_cfg["fresh_s"],
        "dead_reckoning": dr, "displacement": disp,
        "position": c[:, None, :3] + disp,
        "gs_kt": rest[..., 0], "vrate_kfpm": rest[..., 1],
        "track_deg": torch.rad2deg(torch.atan2(rest[..., 2], rest[..., 3])) % 360,
        "mixture": {"horizons_min": [HORIZONS_MIN[i] for i in mh], "mean": mix_mean,
                    "sigma_km": torch.exp(p[..., 2].clamp(-4, 3)) * ms, "weight": p[..., 3].softmax(-1)},
        "outcome": outc.softmax(-1), "outcomes": OUTCOMES, "state_columns": STATE,
        "state_now": state * sstd + smean,
        "raw": {"future_state": fut, "mixture": mix, "outcome": outc, "state": state, "forecast_tokens": fc.float()},
        "index": sel.nonzero(),
    }
    if "hexid" in b:
        out["hexid"] = b["hexid"][sel]
    return out


def to_latlon(x_km, y_km, ref: tuple[float, float]):
    """Inverse of config.enu: km east / north of ref (lat, lon) to latitude, longitude in degrees."""
    k = math.pi / 180 * config.EARTH_R
    x, y = np.asarray(x_km, np.float64) * 1000, np.asarray(y_km, np.float64) * 1000
    return ref[0] + y / k, ref[1] + x / (k * math.cos(math.radians(ref[0])))


__all__ = ["load", "region", "data_config", "dataset", "collate", "embed_windows", "aircraft_embeddings",
           "current_state", "own_forecasts", "to_latlon", "WindowDataset"]
