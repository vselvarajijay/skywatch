"""Extract aircraft and engine records for exact tail/hex pairs in the flight replay."""
import argparse
import csv
import io
import json
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
# FAA Order JO 7360.1, Aircraft Type Designators. These unambiguous registry
# models fill gaps where the replay has no other flight of the same FAA series.
MODEL_DESIGNATORS = {
    "787-9": "B789", "A320-271N": "A20N", "GVIII-G700": "GA7C",
    "P2006T": "P06T", "DA 42 NG": "DA42",
}


def records(archive, name):
    with archive.open(name) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", errors="replace", newline="") as stream:
        yield from csv.DictReader(stream)


def observed_pairs():
    pairs = defaultdict(set)
    with ZipFile(ROOT / "bay-airspace-data.zip") as replay:
        for filename in ["flight-observations.csv", "surface/observations.csv"]:
            for row in records(replay, filename):
                tail = row["registration"]
                if tail.startswith("N") and row.get("kind", "aircraft") == "aircraft":
                    pair = (row["track_id"].lower(), tail)
                    designators = pairs[pair]
                    if row["type_designator"]:
                        designators.add(row["type_designator"])
    return pairs


def extract(path):
    observed = observed_pairs()
    with ZipFile(path) as registry:
        file_date = registry.getinfo("MASTER.txt").date_time
        stamp = "%04d-%02d-%02d" % file_date[:3]
        aircraft = {r["CODE"].strip(): r for r in records(registry, "ACFTREF.txt")}
        engines = {r["CODE"].strip(): r for r in records(registry, "ENGINE.txt")}
        matches = {}
        designators = defaultdict(set)
        for row in records(registry, "MASTER.txt"):
            pair = (row["MODE S CODE HEX"].strip().lower(), "N" + row["N-NUMBER"].strip())
            if pair not in observed or row["STATUS CODE"].strip() != "V":
                continue
            model_code = row["MFR MDL CODE"].strip()
            if model_code not in aircraft:
                continue
            matches[pair] = (model_code, row["ENG MFR MDL"].strip())
            designators[model_code].update(observed[pair])

    entries = {}
    for (hex_id, tail), (model_code, engine_code) in sorted(matches.items()):
        model = aircraft[model_code]
        entry = {"reg": tail, "model": model["MODEL"].strip()}
        # FAA ACFTREF type codes, https://registry.faa.gov/database/ardata.pdf
        rotor_class = {"6": "Rotorcraft", "9": "Gyroplane"}.get(model["TYPE-ACFT"].strip())
        if rotor_class:
            entry["rotorClass"] = rotor_class
        count = model["NO-ENG"].strip()
        if count.isdigit():
            entry["engines"] = int(count)
        # The same FAA make/model/series must have one consistent ICAO designator
        # elsewhere in this replay to fill an omitted type.
        types = designators[model_code]
        if len(types) == 1:
            entry["type"] = next(iter(types))
        elif not types and entry["model"] in MODEL_DESIGNATORS:
            entry["type"] = MODEL_DESIGNATORS[entry["model"]]
        engine = engines.get(engine_code)
        if engine and engine["MODEL"].strip().upper() not in {"", "NONE", "UNKNOWN", "NO ENGINE"}:
            entry["engine"] = " ".join((engine["MFR"].strip(), engine["MODEL"].strip()))
        entries[hex_id] = entry
    return {"date": stamp, "aircraft": entries}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("registry_zip", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "data/build/aircraft-registry.json")
    args = parser.parse_args()
    data = extract(args.registry_zip)
    args.output.write_text(json.dumps(data, separators=(",", ":"), sort_keys=True) + "\n")
    print(f"Matched {len(data['aircraft'])} aircraft from the {data['date']} FAA master file.")
