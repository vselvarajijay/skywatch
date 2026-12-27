"""Quickstart: download Airspace-JEPA and one day of Seattle traffic, then print embeddings and forecasts.

    python examples/quickstart.py                    # CPU is fine: about 5 s after the download
    python examples/quickstart.py --device cuda

Seattle was never in the model's training data, and 2026-12-01 is in its test month.
"""
import argparse

import torch

from skywatch import hub
from skywatch import inference as sw

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--samples", type=int, default=2, help="samples (2-hour contexts) to run")
ap.add_argument("--aircraft", type=int, default=3, help="aircraft to print forecasts for")
ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
a = ap.parse_args()

torch.manual_seed(0)
model = sw.load(device=a.device)                     # weights from the Hugging Face Hub, cached after the first run
region_dir, region, day = hub.download_sample()      # about 35 MB
ds = sw.dataset(model, region, region_dir, days=[day])
print(f"{len(ds)} samples on {day} in {region}; device {a.device}")

items = [ds[i] for i in range(0, len(ds), max(1, len(ds) // a.samples))][:a.samples]
batch = sw.collate(items)

w = sw.embed_windows(model, batch)
print("\nairspace embeddings:", {k: tuple(v.shape) for k, v in w.items()})
e = sw.aircraft_embeddings(model, batch)
print("aircraft embeddings:", {k: tuple(v.shape) for k, v in e.items() if k != "tokens"})
f = sw.own_forecasts(model, batch)
print(f"forecasts for {len(f['current'])} aircraft at {f['horizons_min']} minutes")

ref = ds.cfg.region.ref
sel = batch["mask"][:, model.K - 1]
true, ok = batch["fut_true"][sel], batch["fut_ok"][sel]
for i in f["fresh"].nonzero()[:a.aircraft, 0].tolist():
    c = f["current"][i]
    print(f"\naircraft {int(f['hexid'][i]):06x}: now {c[0]:.1f} km east, {c[1]:.1f} km north, {c[2] * 1000:.0f} ft, "
          f"{c[3]:.0f} kt (heard {f['age_s'][i]:.0f} s before the cutoff)")
    for h, m in enumerate(f["horizons_min"]):
        x, y, alt = f["position"][i, h].tolist()
        lat, lon = sw.to_latlon(x, y, ref)
        err = ""
        if ok[i, h]:
            model_km = (f["displacement"][i, h, :2].cpu() - true[i, h, :2]).norm()
            dr_km = (f["dead_reckoning"][i, h, :2].cpu() - true[i, h, :2]).norm()
            err = f"   error {model_km:5.2f} km (straight line: {dr_km:5.2f} km)"
        print(f"  +{m:>2} min  ({lat:.4f}, {lon:.4f})  {alt * 1000:6.0f} ft  {f['gs_kt'][i, h]:4.0f} kt  "
              f"track {f['track_deg'][i, h]:3.0f}  P(airborne) {f['outcome'][i, h, 0]:.2f}{err}")
