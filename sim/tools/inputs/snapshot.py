"""Seed missing prepared inputs in the working cache from the checked-in replay."""
import shutil
from pathlib import PurePosixPath
from zipfile import ZipFile
from workspace import TOOLS, cache_dir

repo = TOOLS.parent
raw_inputs = {
    "ODbL-1.0.txt": ("airdata", "ODbL-1.0.txt"),
    "airports.csv": ("geo", "airports.csv"),
    "surface/layouts.json.gz": ("surface", "layouts.json.gz"),
    "surface/layout-sources.json": ("surface", "layout-sources.json"),
    "surface/tracks-metadata.json": ("surface", "surface-provenance.json"),
}
prefixes = {"clouds/": ("build", "clouds/"), "satellite/": ("archive", "satellite/"),
            "scenery/": ("surface", ""), "routes/": ("surface", "")}
with ZipFile(repo / "bay-airspace-data.zip") as archive:
    for entry in archive.infolist():
        member = PurePosixPath(entry.filename)
        if member.is_absolute() or ".." in member.parts or entry.is_dir():
            continue
        target = raw_inputs.get(entry.filename)
        for prefix, (group, subdir) in prefixes.items():
            if entry.filename.startswith(prefix):
                target = (group, subdir + entry.filename[len(prefix):])
                break
        if not target:
            continue
        group, name = target
        path = cache_dir(group) / name
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(entry) as source, path.open("wb") as dest:
                shutil.copyfileobj(source, dest)
for group, name in [("build", "flights-full.json.gz"), ("surface", "tracks.json.gz"),
                    ("geo", "geo.json"), ("weather", "weather.json"), ("weather", "terrain.webp")]:
    target = cache_dir(group) / name
    if not target.exists():
        shutil.copyfile(repo / "data" / "build" / name, target)
print("Prepared inputs available in", cache_dir("surface").parent)
