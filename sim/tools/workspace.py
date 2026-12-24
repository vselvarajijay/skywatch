"""Paths shared by the optional recording preparation commands."""
import os
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
DEFAULT_CACHE = TOOLS.parent / ".cache"


def cache_dir(group):
    root = Path(os.environ.get("FLIGHTPATH_CACHE", DEFAULT_CACHE)).expanduser().resolve()
    directory = root / group
    directory.mkdir(parents=True, exist_ok=True)
    return directory
