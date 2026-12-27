"""Score Airspace-JEPA's per-aircraft forecasts on held-out days, against the aircraft's actual positions.

    python examples/evaluate.py                                   # Seattle, 2026-12-01 to 2026-12-03
    python examples/evaluate.py --region bos --days 2026-11-14:2026-12-13 --device cuda
    python examples/evaluate.py --region hnl --out results/hnl.json

For every aircraft heard in the last minute before each cutoff, it compares the model's position at 1, 2, 5,
10 and 15 minutes with where the aircraft really was, and with a straight-line (dead-reckoning) guess from
its last report. It also scores the outcome head (still airborne in the area, on the ground, left the area,
lost coverage). Seattle, Boston and Honolulu were never in the training data.

The model card's headline motion ratio compares a learned readout with and without the embedding, which is
a different (stricter) baseline than the straight line used here.
"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import DataLoader

from skywatch import hub
from skywatch import inference as sw

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--region", default="sea", choices=hub.REGIONS)
ap.add_argument("--days", default="2026-12-01:2026-12-03", help="a day, first:last, or comma-separated")
ap.add_argument("--batch", type=int, default=8)
ap.add_argument("--workers", type=int, default=2)
ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
ap.add_argument("--bf16", action="store_true", help="bfloat16 autocast (faster on GPU; numbers shift slightly)")
ap.add_argument("--out", help="write the results as JSON here")
a = ap.parse_args()

days = hub.parse_days(a.days.split(","))
model = sw.load(device=a.device)
region_dir = hub.download_data(a.region, days)
ds = sw.dataset(model, a.region, region_dir, days=days)
dl = DataLoader(ds, batch_size=a.batch, num_workers=a.workers, collate_fn=sw.collate)
print(f"{a.region}: {len(ds)} samples over {len(days)} days ({days[0]} to {days[-1]}), device {a.device}")

H = len(sw.HORIZONS_MIN)
err_model, err_dr = [[] for _ in range(H)], [[] for _ in range(H)]
hits, nll, n_out = np.zeros(H), np.zeros(H), np.zeros(H)
t0 = time.time()
for batch in dl:
    f = sw.own_forecasts(model, batch, bf16=a.bf16)
    sel = batch["mask"][:, model.K - 1]
    true, ok, label = batch["fut_true"][sel], batch["fut_ok"][sel], batch["outcome"][sel]
    fresh = f["fresh"].cpu()
    em = (f["displacement"][..., :2].cpu() - true[..., :2]).norm(dim=-1)
    ed = (f["dead_reckoning"][..., :2].cpu() - true[..., :2]).norm(dim=-1)
    p = f["outcome"].cpu()
    for h in range(H):
        k = ok[:, h] & fresh
        err_model[h].append(em[k, h].numpy())
        err_dr[h].append(ed[k, h].numpy())
        lab = label[:, h]
        v = (lab >= 0) & fresh
        hits[h] += (p[v, h].argmax(-1) == lab[v]).sum().item()
        nll[h] += -torch.log(p[v, h].gather(-1, lab[v, None]).clamp_min(1e-6)).sum().item()
        n_out[h] += v.sum().item()

rows = []
print(f"\nposition error of aircraft heard in the last minute ({time.time() - t0:.0f} s)\n")
print(f"{'horizon':>8} {'aircraft':>9} {'model median':>13} {'straight line':>14} {'ratio':>6} {'model p90':>10} "
      f"{'outcome acc':>12}")
for h, m in enumerate(sw.HORIZONS_MIN):
    e, d = np.concatenate(err_model[h]), np.concatenate(err_dr[h])
    r = {"minutes": m, "aircraft": int(len(e)), "model_median_km": float(np.median(e)),
         "straight_line_median_km": float(np.median(d)), "model_p90_km": float(np.quantile(e, 0.9)),
         "outcome_accuracy": float(hits[h] / max(n_out[h], 1)), "outcome_nll": float(nll[h] / max(n_out[h], 1))}
    rows.append(r)
    print(f"{m:>6} min {r['aircraft']:>9} {r['model_median_km']:>10.2f} km {r['straight_line_median_km']:>11.2f} km "
          f"{r['model_median_km'] / r['straight_line_median_km']:>6.2f} {r['model_p90_km']:>7.2f} km "
          f"{r['outcome_accuracy']:>11.1%}")

if a.out:
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps({"region": a.region, "days": [str(d) for d in days], "samples": len(ds),
                                       "horizons": rows}, indent=1))
    print(f"\nwrote {a.out}")
