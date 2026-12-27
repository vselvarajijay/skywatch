"""Draw one moment of the replay twice, with the first public weights (step 2,000) and the current ones (step
16,000): docs/assets/checkpoints.png.

    pip install -e ".[plot]"
    python scripts/compare_checkpoints.py
    python scripts/compare_checkpoints.py --region bos --minutes 5 --out bos.png

Reads docs/assets/replay/<region>.json and <region>-step-2000.json (written by build_replay.py). It draws the minute
with the most forecasts that can be checked at the chosen horizon, so the moment is not picked for its result.
Honolulu is the default because its map has few enough aircraft to read.
"""
import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
REPLAY = ROOT / "docs" / "assets" / "replay"
NIGHT, LINE, INK, SOFT, PINK, GOOD, MISS = "#11131c", "#2a2f40", "#f3f4f9", "#a2a8bc", "#ff8acb", "#2bb0c0", "#e38c16"
KM_PER_NM, RIGHT_NM = 1.852, 3

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--region", default="hnl", choices=["sea", "bos", "hnl", "bay_area"])
ap.add_argument("--minutes", type=int, default=10, choices=[1, 2, 5, 10, 15], help="how far ahead")
ap.add_argument("--extent", type=float, default=72.0, help="half-width of each map in km")
ap.add_argument("--out", default=str(ROOT / "docs" / "assets" / "checkpoints.png"))
a = ap.parse_args()

doc = json.loads((REPLAY / f"{a.region}.json").read_text())
old = json.loads((REPLAY / f"{a.region}-step-2000.json").read_text())
h = doc["horizons_min"].index(a.minutes)


def path(track: dict, start: float, end: float) -> np.ndarray:
    """The recorded path in km between two times, or an empty array if it does not cover them."""
    t = np.array(track["t"]) * doc["track_step_s"]
    x, y = np.array(track["x"]) / 100, np.array(track["y"]) / 100
    if t[0] > start or t[-1] < end:
        return np.empty((0, 2))
    s = np.r_[start, t[(t > start) & (t < end)], end]
    return np.c_[np.interp(s, t, x), np.interp(s, t, y)]


moments = []
for hour, old_hour in zip(doc["hours"], old["hours"]):
    for cutoff, rows, old_rows in zip(hour["cutoffs"], hour["forecasts"], old_hour):
        drawn = []
        for r, q in zip(rows, old_rows):
            flown = path(hour["tracks"][r["i"]], cutoff - 10, cutoff + 60 * a.minutes - 10)
            if len(flown):
                drawn.append((flown, *(np.array(p).reshape(-1, 2)[:h + 1] / 100 for p in (q, r["p"]))))
        moments.append((len(drawn), hour["utc"], cutoff - 900, drawn))
n, utc, after, drawn = max(moments, key=lambda m: m[0])
when = np.datetime64(utc.replace(" ", "T")) + np.timedelta64(int(after), "s")

plt.rcParams.update({"font.family": ["Inter", "DejaVu Sans"], "text.color": INK})
fig, axes = plt.subplots(1, 2, figsize=(14, 7.9), dpi=140, facecolor=NIGHT)
for k, (ax, name) in enumerate(zip(axes, ("Step 2,000", "Step 16,000")), 1):
    ax.set(xlim=(-a.extent, a.extent), ylim=(-a.extent, a.extent), aspect="equal", facecolor=NIGHT, xticks=[], yticks=[])
    ax.spines[:].set_color(LINE)
    for o in doc["outlines"]:
        ax.plot(*(np.array(o).reshape(-1, 2) / 100).T, color="#4a5168", lw=0.8, zorder=1)
    for nm in (10, 20, 30):
        ax.add_patch(plt.Circle((0, 0), nm * KM_PER_NM, fill=False, ec=LINE, lw=0.8, ls=(0, (2, 4)), zorder=0))
        ax.annotate(f"{nm} nm", (0, nm * KM_PER_NM), xytext=(3, 3), textcoords="offset points", color=SOFT, fontsize=8)
    for x0, y0, x1, y1 in doc["runways"]:
        ax.plot([x0 / 100, x1 / 100], [y0 / 100, y1 / 100], color=INK, lw=2, zorder=2)
    err = []
    for item in drawn:
        flown, said = item[0], np.r_[item[0][:1], item[k]]
        err.append(np.hypot(*(said[-1] - flown[-1])) / KM_PER_NM)
        right = err[-1] <= RIGHT_NM
        ax.plot(*flown.T, color=INK, lw=1.3, alpha=0.75, zorder=3)
        ax.plot(*said.T, color=PINK, lw=1.8, zorder=4)
        ax.plot(*np.c_[said[-1], flown[-1]], color=GOOD if right else MISS, lw=1, ls=":", zorder=3)
        ax.plot(*said[-1], marker="o" if right else "X", color=GOOD if right else MISS, ms=6.5, mec=NIGHT, mew=0.8, zorder=6)
        ax.plot(*flown[0], marker="o", color=INK, ms=3.5, zorder=5)
    err = np.array(err)
    ax.set_title(name, loc="left", fontsize=17, fontweight="bold", color=INK, pad=10)
    ax.set_title(f"typical miss {np.median(err):.1f} nm  ·  {np.sum(err <= RIGHT_NM)} of {n} within {RIGHT_NM} nm",
                 loc="right", fontsize=11.5, color=SOFT, pad=11)
    print(f"{name}: median {np.median(err):.2f} nm, {np.sum(err <= RIGHT_NM)} of {n} within {RIGHT_NM} nm")
key = [plt.Line2D([], [], color=INK, lw=1.5, label="actual path"), plt.Line2D([], [], color=PINK, lw=2, label="forecast"),
       plt.Line2D([], [], color=GOOD, marker="o", ls="", label=f"right: within {RIGHT_NM} nm at {a.minutes} min"),
       plt.Line2D([], [], color=MISS, marker="X", ls="", label="wrong")]
fig.legend(handles=key, loc="lower left", bbox_to_anchor=(0.012, 0.004), ncols=4, frameon=False, labelcolor=SOFT, fontsize=11)
fig.text(0.986, 0.024, f"{doc['name']}, {str(when).replace('T', ' ')} UTC, {a.minutes} minutes ahead", ha="right", color=SOFT, fontsize=11)
fig.subplots_adjust(left=0.014, right=0.986, top=0.935, bottom=0.062, wspace=0.03)
fig.savefig(a.out, facecolor=NIGHT)
print(f"wrote {a.out}: {when} UTC, {n} aircraft")
