"""Draw one moment of Seattle traffic: the last 15 minutes of every aircraft, the model's forecast for the next
15 minutes, its spread, and where the aircraft actually went.

    pip install -e ".[plot]"
    python examples/forecast_map.py                         # writes forecast_map.png
    python examples/forecast_map.py --sample 40 --out map.png
"""
import argparse

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch

from skywatch import hub
from skywatch import inference as sw
from skywatch.data.window import F

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--sample", type=int, default=50, help="which sample of the day (15-minute steps from midnight UTC)")
ap.add_argument("--aircraft", type=int, default=8, help="how many forecasts to draw (the fastest-moving ones)")
ap.add_argument("--extent", type=float, default=60.0, help="half-width of the map in km")
ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
ap.add_argument("--out", default="forecast_map.png")
a = ap.parse_args()

model = sw.load(device=a.device)
region_dir, region, day = hub.download_sample()
ds = sw.dataset(model, region, region_dir, days=[day])
batch = sw.collate([ds[min(a.sample, len(ds) - 1)]])
f = sw.own_forecasts(model, batch)
K = model.K

# Past tracks of the last past window, back in km (the batch's tokens are normalised).
mean, std = (np.array(model.release["stats"][k], np.float32) for k in ("mean", "std"))
sel = batch["mask"][0, K - 1]
x = batch["tokens"][0, K - 1][sel].numpy() * std + mean            # [M, steps, features]
valid = x[..., F["valid"]] > 0
true = batch["fut_true"][0][sel].numpy()                          # displacement from the last report
ok = batch["fut_ok"][0][sel].numpy()
cur = f["current"].cpu().numpy()
pos = f["position"].cpu().numpy()
mix = {k: v.cpu().numpy() for k, v in f["mixture"].items() if k != "horizons_min"}

fig, ax = plt.subplots(figsize=(9, 9), dpi=130)
for i in range(len(x)):
    ax.plot(x[i, valid[i], F["x_km"]], x[i, valid[i], F["y_km"]], color="0.75", lw=0.8, zorder=1)
inside = (np.abs(cur[:, :2]) < 0.8 * a.extent).all(1)
fresh = f["fresh"].cpu().numpy() & ok[:, 2] & inside
pick = np.flatnonzero(fresh)[np.argsort(-cur[fresh, 3])][:a.aircraft]
for n, i in enumerate(pick):
    c = plt.cm.tab10(n % 10)
    ax.plot(x[i, valid[i], F["x_km"]], x[i, valid[i], F["y_km"]], color=c, lw=1.6, zorder=2)
    ax.scatter(*pos[i, :, :2].T, color=c, s=22, edgecolor="w", lw=0.6, zorder=4)    # positions, not a path
    t = cur[i, :2] + true[i, ok[i], :2]
    ax.plot(*np.r_[cur[i:i + 1, :2], t].T, color=c, lw=1.2, ls=":", zorder=3)
    ax.scatter(*t[-1:].T, color=c, marker="x", s=30, zorder=5)
    h10 = f["mixture"]["horizons_min"].index(10)                   # the likeliest 10-minute component, 1 sigma
    j = mix["weight"][i, h10].argmax()
    ax.add_patch(plt.Circle(mix["mean"][i, h10, j], mix["sigma_km"][i, h10, j], facecolor=c, edgecolor=c,
                            alpha=0.15, lw=0.8, zorder=0))
ax.scatter([0], [0], marker="^", color="k", s=60, zorder=6)
ax.annotate(region.upper(), (0, 0), xytext=(6, -12), textcoords="offset points", fontsize=9)
ax.set(xlim=(-a.extent, a.extent), ylim=(-a.extent, a.extent), aspect="equal",
       xlabel="km east of the airport", ylabel="km north of the airport")
t0 = np.datetime64(int(batch["t0"][0]), "s")
ax.set_title(f"{region.upper()} {t0} UTC: last 15 min (solid), forecast positions at 1, 2, 5, 10 and 15 min (dots),\n"
             "actual path (dotted, x = last known point), 10-minute spread (shaded)", fontsize=9)
fig.tight_layout()
fig.savefig(a.out)
print(f"wrote {a.out}: {len(x)} aircraft, {len(pick)} forecasts drawn")
