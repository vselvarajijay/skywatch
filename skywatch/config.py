"""Configuration: plain YAML read into dataclasses. Unknown or missing keys are errors."""
from __future__ import annotations

import dataclasses
import math
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent      # release: configs/ ships inside the package
NM_M, FT_M, EARTH_R = 1852.0, 0.3048, 6371000.0
MAX_AIRPORTS = 3           # airport slots per region; a region with fewer leaves the rest empty
REGION_FILES = ("configs/regions.yaml", "configs/regions_us.yaml")


@dataclass(frozen=True)
class Runway:
    name: str
    heading: float
    lat: float          # pavement end where this direction starts
    lon: float
    length_ft: float
    displaced_ft: float = 0.0

    @property
    def number(self) -> str:
        return self.name.rstrip("LRC")


@dataclass(frozen=True)
class Airport:
    icao: str
    lat: float
    lon: float
    elev_ft: float
    runways: tuple[Runway, ...]

    @property
    def short(self) -> str:
        return self.icao[1:]


@dataclass(frozen=True)
class Region:
    name: str
    enabled: bool
    airports: tuple[Airport, ...]
    max_alt_ft: float
    timezone: str
    geoid_ft: float | None     # None: estimated from each day's own reports (clean.geoid)
    file_prefix: str
    bbox: dict | None = None   # either a lat/lon box or a circle around the first airport
    radius_nm: float | None = None

    def __post_init__(self):
        if (self.bbox is None) == (self.radius_nm is None):
            raise ValueError(f"region {self.name}: give exactly one of bbox and radius_nm")
        if len(self.airports) > MAX_AIRPORTS:
            raise ValueError(f"region {self.name}: at most {MAX_AIRPORTS} airports")

    @property
    def ref(self) -> tuple[float, float]:
        return self.airports[0].lat, self.airports[0].lon


@dataclass(frozen=True)
class Clean:
    max_gs_kt: float
    max_vrate_fpm: float
    jump_slack_m: float
    max_gap_s: float
    ground_radius_nm: float
    drop_non_icao: bool


@dataclass(frozen=True)
class Window:
    step_s: int
    length_s: int
    stride_s: int
    min_steps: int
    parked_m: float
    drop_parked: bool
    max_aircraft: int | None    # None: every aircraft is kept

    def __post_init__(self):
        if self.length_s % self.stride_s or self.stride_s % self.step_s or 86400 % self.stride_s:
            raise ValueError("step must divide stride, stride must divide length and the day")

    @property
    def steps(self) -> int:
        return self.length_s // self.step_s


@dataclass(frozen=True)
class Sample:
    context: int
    horizons: int
    train_stride_s: int
    eval_stride_s: int


@dataclass(frozen=True)
class Data:
    region: Region
    raw_dir: Path
    out_dir: Path
    clean: Clean
    window: Window
    sample: Sample
    split: dict[str, tuple[date, date]]
    stats_dir: Path | None = None    # where stats.json lives: out_dir, or the root shared by a set of regions
    held_out: bool = False           # never trained on: scored to see whether the model generalises

    @property
    def stats_path(self) -> Path:
        return (self.stats_dir or self.out_dir) / "stats.json"


def regions(extra: tuple[str, ...] = ()) -> dict[str, dict]:
    """Every region of REGION_FILES, plus those of the extra files a data config names (region_files)."""
    out: dict[str, dict] = {}
    for f in (*REGION_FILES, *extra):
        if (ROOT / f).exists():
            for k, v in yaml.safe_load((ROOT / f).read_text()).items():
                if k in out:
                    raise ValueError(f"region {k} is defined twice")
                out[k] = v
    return out


def load_region(name: str, extra: tuple[str, ...] = ()) -> Region:
    r = dict(regions(extra)[name])
    every = yaml.safe_load((ROOT / "configs/airports.yaml").read_text())
    apts = tuple(Airport(a, every[a]["lat"], every[a]["lon"], every[a]["elev_ft"],
                         tuple(Runway(**w) for w in every[a]["runways"])) for a in r.pop("airports"))
    return Region(name=name, airports=apts, **r)


def load(path: str | Path) -> Data:
    c = yaml.safe_load(Path(path).read_text())
    if "regions" in c:
        raise SystemExit(f"{path} names several regions; use config.load_set")
    region = load_region(c.pop("region"))
    if not region.enabled:
        raise SystemExit(f"region {region.name} is disabled in configs/regions.yaml")
    split = {k: (v[0], v[1]) for k, v in c.pop("split").items()}
    if not (split["train"][1] < split["val"][0] and split["val"][1] < split["test"][0]):
        raise ValueError("splits must be in time order and must not overlap")
    return Data(region=region, raw_dir=Path(c.pop("raw_dir")).expanduser().resolve(),
                out_dir=Path(c.pop("out_dir")).expanduser().resolve(),
                clean=Clean(**c.pop("clean")), window=Window(**c.pop("window")), sample=Sample(**c.pop("sample")),
                split=split, **c)


def load_set(path: str | Path) -> list[Data]:
    """Every region a data config names, one Data each. A single-region config gives a list of one.

    A multi-region config has `regions` (a list, or `all` for every enabled one), `held_out` (regions
    kept out of training), `raw_dirs` (searched in order for each region's files) and one `out_dir`,
    holding a folder per region and the normalisation they share."""
    c = yaml.safe_load(Path(path).read_text())
    if "regions" not in c:
        return [load(path)]
    extra = tuple(c.pop("region_files", []))
    names = [k for k, v in regions(extra).items() if v["enabled"]] if c["regions"] == "all" else list(c.pop("regions"))
    c.pop("regions", None)
    held = set(c.pop("held_out", []))
    if held - set(names):
        raise SystemExit(f"held-out regions not in the set: {sorted(held - set(names))}")
    dirs = [Path(d).expanduser().resolve() for d in c.pop("raw_dirs")]
    root = Path(c.pop("out_dir")).expanduser().resolve()
    split = {k: (v[0], v[1]) for k, v in c.pop("split").items()}
    if not (split["train"][1] < split["val"][0] and split["val"][1] < split["test"][0]):
        raise ValueError("splits must be in time order and must not overlap")
    shared = dict(clean=Clean(**c.pop("clean")), window=Window(**c.pop("window")), sample=Sample(**c.pop("sample")))
    if c:
        raise TypeError(f"unknown keys in {path}: {sorted(c)}")
    out = []
    for n in names:
        r = load_region(n, extra)
        if not r.enabled:
            raise SystemExit(f"region {n} is disabled")
        # The METARs come first in a backfill, so they say where a region's files are before any day lands.
        raw = next((d for d in dirs if any(d.glob(f"{r.airports[0].icao}_*_metar.json"))), None)
        if raw is None:
            print(f"note: no files yet for region {n}; skipped")
            continue
        out.append(Data(region=r, raw_dir=raw, out_dir=root / n, split=split, stats_dir=root, held_out=n in held, **shared))
    return out


def fingerprint(cfg: Data) -> dict:
    """The settings that shape the shards, to refuse mixing two configurations in one folder."""
    out = {"region": cfg.region.name, "raw_dir": str(cfg.raw_dir), "clean": dataclasses.asdict(cfg.clean),
           "window": dataclasses.asdict(cfg.window)}
    return out


def enu(lat, lon, ref_lat: float, ref_lon: float):
    """East and north metres from the reference (equirectangular; under 1% off across the region)."""
    k = math.pi / 180 * EARTH_R
    return (lon - ref_lon) * k * math.cos(math.radians(ref_lat)), (lat - ref_lat) * k



