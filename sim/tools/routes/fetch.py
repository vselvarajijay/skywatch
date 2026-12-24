"""Download the two dated adsb.lol releases and verify every archive part."""
import hashlib
import json
import shutil
from urllib.request import Request, urlopen
from workspace import cache_dir


def verify(path, asset):
    if not path.is_file() or path.stat().st_size != asset["size"]:
        return False
    with path.open("rb") as stream:
        return "sha256:" + hashlib.file_digest(stream, "sha256").hexdigest() == asset["digest"]


def fetch(day):
    root = cache_dir("routes")
    tag = f"v2026.12.{day}-planes-readsb-prod-0"
    url = f"https://api.github.com/repos/adsblol/globe_history_2026/releases/tags/{tag}"
    with urlopen(Request(url, headers={"User-Agent":"OpenFlightPath"}), timeout=60) as stream:
        release = json.load(stream)
    manifest = cache_dir("airdata") / "release.json" if day == 13 else root / "release-14.json"
    manifest.write_text(json.dumps(release))
    for asset in sorted(release["assets"], key=lambda value: value["name"]):
        suffix = asset["name"].split(".")[-1]
        target = root / f"day{day}.{suffix}"
        if verify(target, asset):
            continue
        partial = target.with_suffix("." + suffix + ".part")
        with urlopen(asset["browser_download_url"], timeout=90) as stream, partial.open("wb") as out:
            shutil.copyfileobj(stream, out, 1024*1024)
        if not verify(partial, asset):
            raise ValueError(f"Archive checksum mismatch for {asset['name']}")
        partial.replace(target)
        print(f"Verified {target.name}", flush=True)


if __name__ == "__main__":
    for day in (13, 14):
        fetch(day)
