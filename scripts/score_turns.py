"""Score the replay's forecasts by whether the aircraft turned: the "Known issues" table on the project site.

    python scripts/score_turns.py

Reads docs/assets/replay/{sea,bos,hnl}.json and the step-2000 forecasts beside them (written by build_replay.py): six busy test-month hours at the held-out
airports, with a forecast every minute. A forecast is scored if the aircraft was tracked and airborne all the way
to the horizon. Groups, from headings measured over 40 s:

  already turning  heading changing by 0.75 degrees a second or more in the minute before the forecast
  turns later      not yet turning, and its heading then moves 30 degrees or more before the horizon
  stays straight   not turning, and its heading stays within 15 degrees until the horizon
  slight turn      in between

"Turns later" and "stays straight" are known only afterwards. A straight line is close to right by definition for
aircraft that stayed straight, so that column shows what the model gives up, not a fair contest.
"""
import json
from pathlib import Path

import numpy as np

REPLAY = Path(__file__).resolve().parents[1] / "docs" / "assets" / "replay"
GROUPS = ("stays straight", "slight turn", "turns later", "already turning")
KM_PER_NM = 1.852


def wrap(deg):
    return (deg + 180) % 360 - 180


class Track:
    def __init__(self, t: dict, step_s: float):
        self.t = np.array(t["t"]) * step_s
        self.x, self.y = np.array(t["x"]) / 100, np.array(t["y"]) / 100
        self.ground = np.array(t["g"])

    def at(self, s: float):
        """Position in km, or None on the ground, outside the track or in a gap over a minute."""
        k = np.searchsorted(self.t, s)
        if k == 0 or k >= len(self.t) or self.t[k] - self.t[k - 1] > 60 or self.ground[k] or self.ground[k - 1]:
            return None
        return np.array([np.interp(s, self.t, self.x), np.interp(s, self.t, self.y)])

    def heading(self, s: float):
        a, b = self.at(s - 20), self.at(s + 20)
        if a is None or b is None or np.hypot(*(b - a)) < 0.8:
            return None
        return np.degrees(np.arctan2(*(b - a)))


def group(track: Track, cutoff: float, end: float):
    """The group of a forecast made at cutoff, or None if the track does not cover it."""
    before, now = track.heading(cutoff - 70), track.heading(cutoff - 30)
    ahead = [track.heading(s) for s in np.arange(cutoff - 10, end - 19, 20)]
    if before is None or now is None or not ahead or any(h is None for h in ahead):
        return None
    if abs(wrap(now - before)) / 40 >= 0.75:
        return "already turning"
    change = np.abs(np.cumsum(wrap(np.diff([now, *ahead])))).max()
    return "turns later" if change >= 30 else "stays straight" if change < 15 else "slight turn"


scores: dict[tuple, list] = {}
for region in ("sea", "bos", "hnl"):
    doc = json.loads((REPLAY / f"{region}.json").read_text())
    old = json.loads((REPLAY / f"{region}-step-2000.json").read_text())["hours"]
    for hour, old_hour in zip(doc["hours"], old):
        tracks = [Track(t, doc["track_step_s"]) for t in hour["tracks"]]
        for cutoff, rows, old_rows in zip(hour["cutoffs"], hour["forecasts"], old_hour):
            for r, q in zip(rows, old_rows):
                for h, minutes in enumerate(doc["horizons_min"]):
                    end = cutoff + 60 * minutes - 10
                    truth = tracks[r["i"]].at(end)
                    g = group(tracks[r["i"]], cutoff, end) if truth is not None else None
                    if g:
                        err = [np.hypot(*(np.array(p[2 * h:2 * h + 2]) / 100 - truth)) / KM_PER_NM for p in (r["p"], r["s"], q)]
                        scores.setdefault((minutes, g), []).append(err)

print(f"{'ahead':>6}  {'group':<16}{'forecasts':>10}{'share':>7}{'model nm':>10}{'line nm':>9}{'model within 3 nm':>19}{'step 2,000 nm':>15}")
for minutes in doc["horizons_min"]:
    total = sum(len(scores.get((minutes, g), [])) for g in GROUPS)
    for g in GROUPS:
        e = np.array(scores[minutes, g])
        print(f"{minutes:>3} min  {g:<16}{len(e):>10,}{len(e) / total:>7.0%}{np.median(e[:, 0]):>10.2f}"
              f"{np.median(e[:, 1]):>9.2f}{np.mean(e[:, 0] <= 3):>19.0%}{np.median(e[:, 2]):>15.2f}")
