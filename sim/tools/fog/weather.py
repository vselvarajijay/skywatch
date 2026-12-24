"""Build the SFO fog or clear reference observations and GOES cloud imagery."""
import argparse
import csv
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
STARTS = {"fog": datetime(2026, 11, 9, 15, tzinfo=timezone.utc),
          "clear": datetime(2025, 6, 23, 14, tzinfo=timezone.utc),
          "dense": datetime(2024, 12, 18, 15, tzinfo=timezone.utc),
          "clear-wed": datetime(2025, 8, 20, 14, tzinfo=timezone.utc)}
DURATION = 6 * 3600
BBOX = [-123.25, 36.96, -121.42, 38.53]
STATIONS = "APC C83 CCR DVO E16 HAF HWD LVK NUQ O69 OAK PAO RHV SFO SJC SQL STS SUU VCB".split()


def station_source(start):
    end = start + timedelta(days=1)
    params = dict(network="CA_ASOS", station=STATIONS, year1=start.year, month1=start.month, day1=start.day,
                  year2=end.year, month2=end.month, day2=end.day, tz="Etc/UTC", data="all",
                  latlon="yes", format="onlycomma", report_type=[3, 4])
    return "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?" + urlencode(params, doseq=True)


def number(value):
    return None if value in ("", "M", "T") else float(value)


def utc(timestamp):
    return timestamp.strftime("%Y-%m-%dT%H:%M:%SZ")


def reports(cache, recording):
    start = STARTS[recording]
    path = cache/f"area-metar-{start.date()}.csv"
    if not path.exists():
        with urlopen(Request(station_source(start), headers={"User-Agent": "OpenFlightPath replay archive"}), timeout=60) as response:
            path.write_bytes(response.read())
    stations = {}
    for row in csv.DictReader(path.open()):
        station = row["station"]
        when = datetime.fromisoformat(row["valid"]).replace(tzinfo=timezone.utc)
        sec = int((when-start).total_seconds())
        if sec > DURATION or station not in STATIONS:
            continue
        site = stations.setdefault(station, dict(station=station, icao="K"+station,
                                                   lat=number(row["lat"]), lon=number(row["lon"]), reports={}))
        raw = row["metar"]
        clouds = [dict(cover=row[f"skyc{i}"].strip(), baseFt=number(row[f"skyl{i}"]),
                       baseFtAGL=number(row[f"skyl{i}"])) for i in range(1, 5) if row[f"skyc{i}"] not in ("", "M")]
        temp = number(row["tmpf"])
        site["reports"][sec] = dict(sec=sec, minute=sec//60, utc=utc(when), raw=raw,
                                    visibilityMi=number(row["vsby"]), visibilityBelow=bool(re.search(r"\bM[\d/]+SM\b", raw)),
                                    tempC=None if temp is None else round((temp-32)*5/9, 1),
                                    temperatureF=temp, dewpointF=number(row["dwpf"]), windKt=number(row["sknt"]),
                                    windFromDeg=number(row["drct"]), windVariable="VRB" in raw, gustKt=number(row["gust"]),
                                    altimeterInHg=number(row["alti"]), clouds=clouds,
                                    weatherCodes=[] if row["wxcodes"] in ("M", "") else row["wxcodes"].split())
    for site in stations.values():
        samples = site.pop("reports")
        times = sorted(samples)
        prior = [s for s in times if s < 0]
        times = prior[-1:]+[s for s in times if s >= 0]
        site["observations"] = [samples[s] for s in times]
    samples = stations.get("SFO", {}).get("observations", [])
    if not samples or samples[0]["sec"] > 0 or samples[-1]["sec"] < DURATION-3600:
        raise ValueError("Incomplete KSFO report window")
    if recording in ("dense", "fog") and not any(r["visibilityBelow"] for r in samples):
        raise ValueError("Expected dense fog missing from archived KSFO reports")
    if recording.startswith("clear") and any(r["visibilityMi"] != 10 or r["weatherCodes"] for r in samples):
        raise ValueError("Expected 10-mile visibility and no significant weather at KSFO")
    return stations


def write_weather(output_dir, recording, stations, frames):
    start = STARTS[recording]
    source = station_source(start)
    payload = dict(startUTC=utc(start), duration=DURATION, bbox=BBOX, crs="EPSG:3857", station="KSFO",
                   reports=stations["SFO"]["observations"], stations=stations, frames=frames,
                   source="Iowa Environmental Mesonet ASOS / METAR archive", sourceURL=source,
                   imagery="GOES-18 ABI visible (0.64 µm), clear sky mask and cloud-top height",
                   imageryNote="Visible reflectance supplies cloud texture. Warmer white marks sampled cloud tops below 2 km MSL; cooler gray marks higher or unclassified clouds. The cloud-top retrieval has a 10 km nominal grid. Surface fog is confirmed locally by METAR visibility. Scans are sampled roughly every 15 minutes. The replay interpolates cloud motion and opacity between their completion times.",
                   sources=[{"name":"Iowa Environmental Mesonet station reports","url":source},
                            {"name":"NOAA GOES-18 ABI imagery","url":"https://registry.opendata.aws/noaa-goes/"},
                            {"name":"NOAA GOES-R cloud-top height product","url":"https://www.goes-r.gov/products/baseline-CTH.html"}])
    if recording == "dense":
        payload["imageryNote"] += " Twilight scans use the ABI cloud mask and retrieved cloud-top height where the visible channel is dark."
    (output_dir/f"{recording}-weather.json").write_text(json.dumps(payload, separators=(",",":"))+"\n")
    print(f"{len(frames)} satellite frames, {len(stations)} stations, {len(payload['reports'])} KSFO reports")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--recording", choices=STARTS, default="fog")
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--output-dir", type=Path, default=ROOT/"data"/"build")
    args = parser.parse_args()
    cache = args.cache or Path.home()/".cache"/"flightpath"/f"sfo-{args.recording}"
    cache.mkdir(parents=True, exist_ok=True)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    stations = reports(cache, args.recording)
    from satellite import build_frames
    from motion import build_motion
    frames = build_frames(cache, args.output_dir/args.recording, BBOX, STARTS[args.recording], DURATION,
                          use_twilight_mask=args.recording == "dense")
    build_motion(frames, args.output_dir, args.recording)
    if args.recording in ("fog", "dense"):
        from heights import build_heights
        build_heights(cache, args.output_dir, args.recording, frames, BBOX, STARTS[args.recording], DURATION)
    write_weather(args.output_dir, args.recording, stations, frames)


if __name__ == "__main__":
    main()
