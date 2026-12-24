"""Prepare the observed satellite cloud-top heights used for the tilted map."""
import argparse
import base64
import csv
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path

import numpy as np

from satellite import download, sample

WIDTH = 48
MISSING = 65535
RECORDINGS = ("fog", "dense")


def pilot_tops(start, duration):
    records = []
    with Path(__file__).with_name("sfo-pilot-tops.csv").open() as handle:
        for row in csv.DictReader(handle):
            when = datetime.strptime(row["validUTC"], "%Y%m%d%H%M").replace(tzinfo=timezone.utc)
            sec = int((when - start).total_seconds())
            if 0 <= sec <= duration:
                records.append(dict(sec=sec, utc=when.isoformat(), topFt=int(row["topFt"]),
                                    lon=float(row["lon"]), lat=float(row["lat"]), aircraft=row["aircraft"],
                                    raw=row["report"], product=row["product"]))
    return records


def build_heights(cache, output_dir, recording, frames, bbox, start, duration):
    west, south, east, north = bbox
    northing, southing = np.arcsinh(np.tan(np.radians([north, south])))
    height = round(WIDTH * (northing-southing) / math.radians(east-west))
    lat = np.degrees(np.arctan(np.sinh(northing - (np.arange(height)+.5) * (northing-southing)/height)))
    lon = west + (np.arange(WIDTH)+.5) * (east-west)/WIDTH
    lon, lat = np.meshgrid(lon, lat)

    def grid(frame):
        path = download(frame["heightURL"], cache)
        # The existing sampler takes the nearest native HT and its matching DQF.
        top = sample(path, "HT", "height", lon, lat)
        valid = np.isfinite(top) & (top >= 0) & (top <= 20000)
        packed = np.full(top.shape, MISSING, dtype="<u2")
        packed[valid] = np.rint(top[valid]).astype("<u2")
        return {"sec": frame["sec"], "topM": base64.b64encode(packed).decode("ascii")}

    with ThreadPoolExecutor(4) as pool:
        records = list(pool.map(grid, frames))
    payload = dict(bbox=bbox, width=WIDTH, height=height, crs="EPSG:3857", missing=MISSING,
                   encoding="Base64 little-endian uint16 metres above mean sea level. North-first row-major cell centers.",
                   source="NOAA GOES-18 ABI-L2-ACHAC HT, DQF 0, nearest native pixel. Source URLs are in the matched weather frames.",
                   pilotSourceURL=("https://mesonet.agron.iastate.edu/cgi-bin/request/gis/pireps.py?"
                                   f"year1={start.year}&month1={start.month}&day1={start.day}&hour1=15"
                                   f"&year2={start.year}&month2={start.month}&day2={start.day}&hour2=21"
                                   "&filter=1&degrees=0.5&lon=-122.38&lat=37.62&fmt=csv"),
                   pilotTops=pilot_tops(start, duration), frames=records)
    destination = output_dir/f"{recording}-heights.json"
    destination.write_text(json.dumps(payload, separators=(",", ":"))+"\n")
    print(f"{len(records)} cloud-top grids, {WIDTH} × {height}: {destination}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--recording", required=True, choices=RECORDINGS)
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).resolve().parents[2]/"data"/"build")
    args = parser.parse_args()
    cache = args.cache or Path.home()/".cache"/"flightpath"/f"sfo-{args.recording}"
    cache.mkdir(parents=True, exist_ok=True)
    weather = json.loads((args.output_dir/f"{args.recording}-weather.json").read_bytes())
    build_heights(cache, args.output_dir, args.recording, weather["frames"], weather["bbox"],
                  datetime.fromisoformat(weather["startUTC"].replace("Z", "+00:00")), weather["duration"])


if __name__ == "__main__":
    main()
