"""Retrieve the IEM export and restore the station and NWS reference snapshots."""
import gzip
import shutil
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from workspace import cache_dir

root = cache_dir("weather")
params = dict(network="CA_ASOS", year1=2026, month1=12, day1=13, year2=2026, month2=12,
              day2=14, data="all", tz="Etc/UTC", format="onlycomma", latlon="yes", elev="yes",
              report_type=[3, 4])
url = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?" + urlencode(params, doseq=True)
if not (root / "ca.csv").exists():
    partial = root / "ca.csv.part"
    with urlopen(Request(url, headers={"User-Agent":"OpenFlightPath"}), timeout=90) as stream, partial.open("wb") as dest:
        shutil.copyfileobj(stream, dest)
    if not partial.read_bytes().startswith(b"station,valid"):
        raise ValueError("Unexpected IEM export format")
    partial.replace(root / "ca.csv")
for name in ("stations.json", "nws-ksfo.json"):
    if not (root / name).exists():
        snapshot = Path(__file__).parent / "observations" / (name + ".gz")
        (root / name).write_bytes(gzip.decompress(snapshot.read_bytes()))
