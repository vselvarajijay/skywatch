"""Download the Airspace-JEPA weights and test data from the Hugging Face Hub.

    python scripts/download_data.py --sample                          # weights + one Seattle day (about 220 MB)
    python scripts/download_data.py --region bos --days 2026-12-01:2026-12-07
    python scripts/download_data.py --region hnl --all                # the region's whole test month
    python scripts/download_data.py --raw                             # raw ADS-B + METAR, for skywatch.preprocess
    python scripts/download_data.py --sample --local-dir data         # plain files instead of the HF cache

Prepared regions: sea (Seattle), bos (Boston), hnl (Honolulu), 2026-11-14 to 2026-12-13. The model never
trained on any of them.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from skywatch import hub  # noqa: E402

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
what = ap.add_mutually_exclusive_group()
what.add_argument("--sample", action="store_true", help=f"one day: {hub.SAMPLE[0]} {hub.SAMPLE[1]} (the default)")
what.add_argument("--days", help="a day, first:last, or comma-separated (with --region)")
what.add_argument("--all", action="store_true", help="every day of --region")
what.add_argument("--raw", action="store_true", help="three days of raw Seattle ADS-B and METAR files")
ap.add_argument("--region", default=hub.SAMPLE[0], choices=hub.REGIONS)
ap.add_argument("--no-model", action="store_true", help="skip the weights")
ap.add_argument("--local-dir", help="download here as plain files, instead of into the Hugging Face cache")
a = ap.parse_args()

local = Path(a.local_dir) if a.local_dir else None
if not a.no_model:
    m = hub.download_model(local_dir=local / "model" if local else None)
    hub.verify_model(m)
    print(f"model:  {m}  (sha256 checked)")
if a.raw:
    print(f"raw:    {hub.download_raw(local_dir=local / 'data' if local else None)}")
else:
    days = None if a.all else a.days.split(",") if a.days else [hub.SAMPLE[1]]
    try:
        out = hub.download_data(a.region, days, local_dir=local / "data" if local else None)
    except ValueError as e:
        sys.exit(f"error: {e}")
    n = len(list((out / "shards").glob("????-??-??")))
    print(f"data:   {out}  ({n} days of {a.region} on disk)")
