"""Check the published Dec 13 replay extract against its accompanying inventory."""

import csv
import gzip
import hashlib
import io
import json
from collections import Counter
from pathlib import Path
from zipfile import ZipFile


def rows(bundle, filename):
    with bundle.open(filename) as stream, io.TextIOWrapper(
        stream, encoding="utf-8", newline=""
    ) as reader:
        yield from csv.DictReader(reader)


def check_observations(bundle, filename, category, expected):
    counts = Counter()
    for row in rows(bundle, filename):
        assert 0 <= float(row["seconds_since_noon_pst"]) <= 10800
        assert 36.85 <= float(row["latitude"]) <= 38.95
        assert -123.65 <= float(row["longitude"]) <= -121.15
        counts[row[category]] += 1
    assert counts == expected, (filename, counts)


def check_archive():
    path = Path(__file__).resolve().parents[1] / "bay-airspace-data.zip"
    with ZipFile(path) as bundle:
        assert bundle.testzip() is None
        check_observations(
            bundle, "flight-observations.csv", "position_status",
            {"airborne": 146040, "ground": 29798, "unknown": 15}
        )
        check_observations(
            bundle, "surface/observations.csv", "kind", {"aircraft": 42873, "vehicle": 2512}
        )
        reports = list(rows(bundle, "airport-weather.csv"))
        assert len({row["station_id"] for row in reports}) == 19
        assert Counter(row["prior_to_window"] for row in reports) == {"0": 92, "1": 19}
        assert len(list(rows(bundle, "airports.csv"))) == 34
        widths = json.loads(bundle.read("scenery/sf-road-widths.json"))
        assert widths["centerlinesSHA256"] == hashlib.sha256(bundle.read("scenery/city-roads.json.gz")).hexdigest()
        shores = json.loads(gzip.decompress(bundle.read("scenery/bay-shorelines.geojson.gz")))
        assert len({f["properties"]["county"] for f in shores["features"] if f["geometry"]["coordinates"]}) == 9
        for name in ("city-relief.json.gz", "city-building-parts.json.gz", "sf-road-widths.json"):
            assert bundle.read("scenery/" + name) == (path.parent / "data" / "build" / name).read_bytes()
    print("Replay CSV coordinates, time window, record counts and archive CRCs passed.")


if __name__ == "__main__":
    check_archive()
