"""Download the released model and test data from the Hugging Face Hub.

    from skywatch import hub
    model_dir = hub.download_model()                     # weights, config and normalisation
    sea = hub.download_data("sea", ["2026-12-01"])       # prepared shards of one region; returns its folder

Files are cached by huggingface_hub (HF_HOME, by default ~/.cache/huggingface), so repeated calls are free.
"""
from __future__ import annotations

import hashlib
import json
from datetime import date, timedelta
from pathlib import Path

MODEL_REPO = "vselvarajijay/Airspace-JEPA"
DATA_REPO = "vselvarajijay/Airspace-JEPA-data"
MODEL_FILES = ["model.safetensors", "config.json", "normalisation.json", "manifest.json", "LICENSE-DATA.txt"]

# The prepared regions in the dataset: airports the model never trained on, over its test month.
REGIONS = ("sea", "bos", "hnl")
TEST_MONTH = (date(2026, 11, 14), date(2026, 12, 13))
SAMPLE = ("sea", date(2026, 12, 1))         # the one day the quickstart uses (about 35 MB)


def download_model(revision: str | None = None, local_dir: str | Path | None = None) -> Path:
    """The model folder (model.safetensors, config.json, normalisation.json, manifest.json)."""
    from huggingface_hub import snapshot_download
    return Path(snapshot_download(MODEL_REPO, allow_patterns=MODEL_FILES, revision=revision, local_dir=local_dir))


def verify_model(path: str | Path) -> None:
    """Check the downloaded files against the sha256 sums in manifest.json. Raises ValueError on a mismatch."""
    path = Path(path)
    manifest = json.loads((path / "manifest.json").read_text())
    for name, meta in manifest["files"].items():
        h = hashlib.sha256()
        with open(path / name, "rb") as f:
            for block in iter(lambda: f.read(1 << 20), b""):
                h.update(block)
        if h.hexdigest() != meta["sha256"]:
            raise ValueError(f"{name}: sha256 does not match manifest.json")


def parse_days(spec: str | list | None) -> list[date] | None:
    """'2026-12-01', '2026-12-01:2026-12-07' (inclusive), a list of either, or None (every day)."""
    if spec is None:
        return None
    out: list[date] = []
    for part in ([spec] if isinstance(spec, (str, date)) else spec):
        if isinstance(part, date):
            out.append(part)
            continue
        a, _, b = str(part).partition(":")
        first, last = date.fromisoformat(a), date.fromisoformat(b or a)
        if last < first:
            raise ValueError(f"empty day range {part}")
        out += [first + timedelta(days=k) for k in range((last - first).days + 1)]
    return sorted(set(out))


def download_data(region: str = SAMPLE[0], days: str | list | None = None, revision: str | None = None,
                  local_dir: str | Path | None = None) -> Path:
    """Prepared shards of one region, for the given days (see parse_days; None: every day in the dataset).
    Returns the region folder, <...>/<region>, which holds shards/<YYYY-MM-DD>/; pass it to inference.dataset."""
    from huggingface_hub import snapshot_download
    if region not in REGIONS:
        raise ValueError(f"unknown region {region!r}; the dataset has {', '.join(REGIONS)}")
    picked = parse_days(days)
    patterns = [f"{region}/shards/*"] if picked is None else [f"{region}/shards/{d}/*" for d in picked]
    root = Path(snapshot_download(DATA_REPO, repo_type="dataset", allow_patterns=patterns, revision=revision,
                                  local_dir=local_dir))
    out = root / region
    have = {p.name for p in (out / "shards").glob("????-??-??")} if out.exists() else set()
    missing = [str(d) for d in picked or () if str(d) not in have]
    if missing:
        raise ValueError(f"not in the dataset for {region}: {', '.join(missing)} "
                         f"(it covers {TEST_MONTH[0]} to {TEST_MONTH[1]})")
    return out


def download_sample(revision: str | None = None, local_dir: str | Path | None = None) -> tuple[Path, str, date]:
    """The quickstart's day: (region folder, region, day)."""
    region, day = SAMPLE
    return download_data(region, [day], revision, local_dir), region, day


def download_raw(revision: str | None = None, local_dir: str | Path | None = None) -> Path:
    """Raw ADS-B and METAR files for three Seattle days, to try skywatch.preprocess. Returns the raw folder."""
    from huggingface_hub import snapshot_download
    return Path(snapshot_download(DATA_REPO, repo_type="dataset", allow_patterns=["raw/sea/*"], revision=revision,
                                  local_dir=local_dir)) / "raw" / "sea"
