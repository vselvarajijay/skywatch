"""Build the real scenery of the 3D page (docs/sim-gta6.html): docs/assets/scenery/<region>/.

    pip install duckdb pillow scipy shapely
    python scripts/build_scenery.py                    # every airport
    python scripts/build_scenery.py --region hnl

Everything is in metres east and north of the region's reference point (skywatch.config.enu). Per region:

  near.webp, mid.webp, far.webp   aerial photographs, north up, over three nested squares
  height.webp                     ground heights over the mid square, far-height.webp over the far one: red and green
                                  are (metres + 100) * 5 as 16 bits, below zero under water; blue is 255 on lakes that
                                  lie above the sea
  objects.bin                     int16 buildings [x, y, width, depth, height dm, rotation in 1/100 rad], then
                                  int16 street lights [x / 2, y / 2, class]
  scene.json                      the squares, the counts, runway lights, bridges and main roads

Places in CLOSE also get detail-<n>.webp, a sharper photograph, and shapes.bin, the true shapes of their larger
buildings: int16 per block [rings, triangles, ground dm, base dm, eaves dm, top dm, color, style], then per ring [points, x, y, ...]
in 0.1 m from the square's centre, then the roof's triangles as indices into those points. Color is RGB 5-5-5, or -1.

Sources: USGS National Map orthoimagery (public domain), Mapzen terrain tiles on AWS (SRTM, 3DEP and others), and
Overture Maps buildings, roads and water (OpenStreetMap contributors and others, ODbL). Downloads are kept in --cache.
"""
import argparse
import io
import json
import math
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import duckdb
import numpy as np
import shapely
from PIL import Image, ImageColor, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
OVERTURE = "s3://overturemaps-us-west-2/release/2026-12-16.0"
IMAGERY = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"
TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
M_PER_DEG = math.pi / 180 * 6371000.0
FAR_KM = 200
OBJECTS_KM = 32           # buildings and roads are fetched this far from the reference
# region: reference, then the near and mid squares as (east km, north km, side km)
PLACES = {
    "sea": ((47.447943, -122.310276), (0, 8, 26), (0, 4, 80)),
    "bos": ((42.36197, -71.0079), (-2, 0, 22), (0, 0, 80)),
    "hnl": ((21.318387, -157.92567), (3, -1, 26), (0, 6, 80)),
    "bay_area": ((37.619806, -122.374821), (3, 8, 26), (14, -4, 100)),
}
# Squares shown in close detail, and what stands out in them (lat, lon): landmarks lit from below at night, and the
# observation wheel with its radius in metres and the bearing of its pier.
CLOSE = {"sea": [(-1.9, 17.6, 6.5), (0, 0.2, 6.5)]}
FLOODLIT = {"sea": [(47.6205, -122.3493), (47.5952, -122.3316), (47.5914, -122.3325), (47.6221, -122.3540)]}
WHEELS = {"sea": [(47.6061, -122.3425, 26, 235)]}
# Suspension bridges: the deck's height at mid span and the tops of its towers, metres above the water (lat, lon).
TOWERS = {
    "Golden Gate Bridge": (67, 227, [(37.8141, -122.4778), (37.8254, -122.4793)]),
    "San Francisco Bay Bridge": (60, 158, [(37.7908, -122.3858), (37.7954, -122.3813), (37.7999, -122.3769), (37.8045, -122.3724)]),
    "Tacoma Narrows Bridge": (57, 155, [(47.2667, -122.5480), (47.2714, -122.5538)]),
}
SPACING = {"motorway": 80, "trunk": 70, "primary": 65, "secondary": 80, "tertiary": 110, "residential": 120}

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--region", choices=PLACES, action="append")
ap.add_argument("--buildings", type=int, default=70000, help="at most this many per region, the most visible first")
ap.add_argument("--lights", type=int, default=60000, help="at most this many street lights per region")
ap.add_argument("--cache", default=str(ROOT / "data" / "scenery"))
ap.add_argument("--out", default=str(ROOT / "docs" / "assets" / "scenery"))
a = ap.parse_args()
cache = Path(a.cache)


def fetch(url: str, path: Path) -> bytes | None:
    """A tile, from the cache if it is there; None if the server has none."""
    if path.exists():
        return path.read_bytes() or None
    path.parent.mkdir(parents=True, exist_ok=True)
    for wait in (0, 1, 4, 10):
        time.sleep(wait)
        try:
            with urllib.request.urlopen(url, timeout=40) as r:
                data = r.read()
            path.write_bytes(data)
            return data
        except urllib.error.HTTPError as e:
            if e.code in (400, 403, 404):
                path.write_bytes(b"")
                return None
        except OSError:
            pass
    raise RuntimeError(f"no answer for {url}")


def mosaic(kind: str, ref, square, n: int, z: int) -> np.ndarray:
    """An n x n x 3 float array, north up, over a square (east km, north km, side km), from web-mercator tiles."""
    ex, ny, side = (v * 1000 for v in square)
    axis = ((np.arange(n) + 0.5) / n - 0.5) * side
    lon = ref[1] + (ex + axis) / M_PER_DEG / math.cos(math.radians(ref[0]))
    lat = ref[0] + (ny - axis) / M_PER_DEG
    size = 256 * 2 ** z
    px = (lon + 180) / 360 * size - 0.5
    py = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * size - 0.5
    x0, x1, y0, y1 = (int(v) // 256 for v in (px[0], px[-1] + 1, py[0], py[-1] + 1))
    url, ext = (IMAGERY, "jpg") if kind == "imagery" else (TERRAIN, "png")
    big = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256, 3), np.uint8)

    def one(t):
        x, y = t
        data = fetch(url.format(z=z, x=x, y=y), cache / kind / str(z) / str(x) / f"{y}.{ext}")
        if data:
            big[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = np.asarray(Image.open(io.BytesIO(data)).convert("RGB"))
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(one, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]))
    if kind == "terrain":
        f = big.astype(np.float32)
        layers = [f[..., 0] * 256 + f[..., 1] + f[..., 2] / 256 - 32768]
    else:
        layers = [big[..., c].astype(np.float32) for c in range(3)]
    # average down first where the tiles are much finer than the picture
    k = max(1, int((px[-1] - px[0]) / n + 0.35))
    at = np.meshgrid(py - y0 * 256, px - x0 * 256, indexing="ij")
    return np.stack([ndimage.map_coordinates(ndimage.uniform_filter(v, k) if k > 1 else v, at, order=1, mode="nearest") for v in layers], -1)


def overture(region: str, ref) -> dict[str, list]:
    """Rows of the Overture extracts for a region, fetched once."""
    con = duckdb.connect()
    con.execute("install httpfs; load httpfs; install spatial; load spatial; set s3_region='us-west-2'; set threads=3; set memory_limit='6GB'")

    def box(km):
        d = km / 111.2
        e = d / math.cos(math.radians(ref[0]))
        return f"bbox.xmin<{ref[1] + e} and bbox.xmax>{ref[1] - e} and bbox.ymin<{ref[0] + d} and bbox.ymax>{ref[0] - d}"
    queries = {
        "water": f"select subtype, class, names.primary as name, ST_AsWKB(geometry) g from read_parquet('{OVERTURE}/theme=base/type=water/*') "
                 f"where {box(100)} and ST_GeometryType(geometry) in ('POLYGON','MULTIPOLYGON')",
        "roads": f"select class, names.primary as name, road_flags, ST_AsWKB(geometry) g from read_parquet('{OVERTURE}/theme=transportation/type=segment/*') "
                 f"where {box(OBJECTS_KM)} and subtype='road' and class in {tuple(SPACING)}",
        "build": f"select height, num_floors, ST_AsWKB(geometry) g from read_parquet('{OVERTURE}/theme=buildings/type=building/*') where {box(OBJECTS_KM)}",
    }
    out = {}
    for name, sql in queries.items():
        path = cache / "overture" / f"{region}-{name}.parquet"
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            con.execute(f"copy ({sql}) to '{path}' (format parquet)")
        cols = {"water": "subtype, class, name", "roads": "class, name, road_flags", "build": "height, num_floors"}[name]
        rows = con.execute(f"select {cols}, g from '{path}'").fetchall()
        g = shapely.from_wkb([bytes(r[-1]) for r in rows])
        k = M_PER_DEG * math.cos(math.radians(ref[0]))
        g = shapely.transform(g, lambda c: np.c_[(c[:, 0] - ref[1]) * k, (c[:, 1] - ref[0]) * M_PER_DEG])
        out[name] = [(*r[:-1], s) for r, s in zip(rows, g)]
    return out


def extract(region: str, name: str, ref, cols: str, theme: str, kind: str, squares, where: str = "true") -> list:
    """Rows of an Overture table inside the squares, geometry last and in metres, fetched once."""
    path = cache / "overture" / f"{region}-{name}.parquet"
    con = duckdb.connect()
    con.execute("install httpfs; load httpfs; install spatial; load spatial; set s3_region='us-west-2'; set threads=3")
    k = M_PER_DEG * math.cos(math.radians(ref[0]))
    if not path.exists():
        boxes = " or ".join(f"(bbox.xmin<{ref[1] + (x + s / 2) * 1000 / k} and bbox.xmax>{ref[1] + (x - s / 2) * 1000 / k} and "
                            f"bbox.ymin<{ref[0] + (y + s / 2) * 1000 / M_PER_DEG} and bbox.ymax>{ref[0] + (y - s / 2) * 1000 / M_PER_DEG})" for x, y, s in squares)
        con.execute(f"copy (select {cols}, ST_AsWKB(geometry) g from read_parquet('{OVERTURE}/theme={theme}/type={kind}/*') "
                    f"where ({boxes}) and {where}) to '{path}' (format parquet)")
    rows = con.execute(f"select * from '{path}'").fetchall()
    move = lambda c: np.c_[(c[:, 0] - ref[1]) * k, (c[:, 1] - ref[0]) * M_PER_DEG]
    return [(*r[:-1], shapely.transform(shapely.from_wkb(bytes(r[-1])), move)) for r in rows]


def heights(ref, square, n: int, z: int, water: list) -> tuple[np.ndarray, np.ndarray]:
    """Ground height with the water cut below zero, sloping away from its real shore; and the raised lakes."""
    h = mosaic("terrain", ref, square, n, z)[..., 0]
    ex, ny, side = (v * 1000 for v in square)
    fine = Image.new("L", (n * 2, n * 2))
    draw = ImageDraw.Draw(fine)
    cell = side / n
    for subtype, cls, _, g in water:
        if subtype in ("human_made", "pond", "spring", "wastewater") or cls in ("swimming_pool", "basin", "wastewater", "shoal"):
            continue
        if g.area < max(8000, 3 * cell * cell):
            continue
        for p in getattr(g, "geoms", [g]):
            to = lambda ring: [((x - ex) / side * 2 * n + n, (ny - y) / side * 2 * n + n) for x, y in ring.coords]
            if len(p.interiors) == 0:
                draw.polygon(to(p.exterior), fill=255)
            else:                                    # islands: draw apart, then add
                part = Image.new("L", fine.size)
                d = ImageDraw.Draw(part)
                d.polygon(to(p.exterior), fill=255)
                for ring in p.interiors:
                    d.polygon(to(ring), fill=0)
                fine.paste(255, mask=part)
    wet = np.asarray(fine) > 127
    # the sea beyond the mapped shore: large areas of terrain at or below zero
    low = np.kron(h <= 0.05, np.ones((2, 2), bool))
    lab, m = ndimage.label(low)
    if m:
        size = np.bincount(lab.ravel())
        wet = wet | ((size > 6000)[lab] & (lab > 0))
    dist = (ndimage.distance_transform_edt(wet) - ndimage.distance_transform_edt(~wet)).astype(np.float32)
    dist = dist.reshape(n, 2, n, 2).mean((1, 3)) * cell / 2                       # metres from the shore, wet positive
    lab, m = ndimage.label(dist > 0)
    lake = np.zeros_like(h, bool)
    if m:
        level = ndimage.median(h, lab, np.arange(1, m + 1))
        up = np.r_[False, level > 14]
        lake = up[lab]
        h = np.where(lake, np.r_[0, level][lab], h)
    dry = np.maximum(h, 0.4 + np.minimum(np.maximum(-dist, 0) * 0.03, 2.2))
    return np.where((dist > 0) & ~lake, -np.clip(dist * 0.04, 0.4, 55), dry), lake


def save_heights(path: Path, h: np.ndarray, lake: np.ndarray) -> None:
    v = np.round((np.clip(h, -99, 5000) + 100) * 5).astype(np.uint16)
    Image.fromarray(np.stack([v >> 8, v & 255, lake * 255], -1).astype(np.uint8)).save(path, lossless=True, quality=100, method=6)


def in_square(p, square) -> np.ndarray:
    return np.abs(p - np.array(square[:2]) * 1000).max(-1) < square[2] * 500


def rgb555(color) -> int:
    try:
        c = ImageColor.getrgb(color)
        return (c[0] >> 3) << 10 | (c[1] >> 3) << 5 | c[2] >> 3
    except (ValueError, AttributeError, TypeError):
        return -1


def shapes(rows: list, region: str, ref, sample) -> tuple[np.ndarray, list, list]:
    """The larger buildings of the close squares in their true shape, split into the parts that were mapped.
    Returns the packed blocks, the number of values per square, and the rows that remain to be drawn as boxes."""
    squares = CLOSE.get(region, [])
    k = M_PER_DEG * math.cos(math.radians(ref[0]))
    local = lambda la, lo: shapely.Point((lo - ref[1]) * k, (la - ref[0]) * M_PER_DEG)
    lit = [local(*q) for q in FLOODLIT.get(region, [])]
    wheels = [local(*q[:2]) for q in WHEELS.get(region, [])]
    parts = extract(region, "parts", ref, "height, min_height, num_floors, min_floor, roof_shape, roof_height, facade_color",
                    "buildings", "building_part", squares) if squares else []
    tree = shapely.STRtree([p[-1].representative_point() for p in parts])
    out, counts, rest = [[] for _ in squares], [0] * len(squares), []

    def block(n, g, ground, base, top, eaves, color, style):
        for p in getattr(g, "geoms", [g]):
            if p.geom_type != "Polygon" or p.area < 2 or top <= base:
                continue
            p = shapely.orient_polygons(p.simplify(0.25))
            origin = np.array(squares[n][:2]) * 1000
            rings = [np.round((np.array(q.coords)[:-1] - origin) * 10).astype(int) for q in (p.exterior, *p.interiors)]
            index = {tuple(c): i for i, c in enumerate(np.concatenate(rings).tolist())}
            tri = []
            for t in shapely.constrained_delaunay_triangles(p).geoms:
                c = np.round((np.array(t.exterior.coords)[:3] - origin) * 10).astype(int).tolist()
                tri += [index.get(tuple(q), 0) for q in c]
            v = [len(rings), len(tri) // 3, round(ground * 10), *(round((ground + q) * 10) for q in (base or -6, eaves, top)), color, style]
            for q in rings:
                v += [len(q), *q.ravel().tolist()]
            if max(map(abs, v)) < 32768:
                out[n].append(v + tri)
                counts[n] += len(v) + len(tri)

    for row in rows:
        g, c = row[-1], row[-1].centroid
        n = next((i for i, q in enumerate(squares) if in_square(np.array([c.x, c.y]), q)), None)
        high = height_of(row[0], row[1], g.area)
        if n is None or (high < 11 and g.area < 500):
            rest.append(row)
            continue
        if any(g.distance(w) < 12 and g.area < 900 for w in wheels):
            continue
        ground = max(0.0, float(sample(np.array([[c.x, c.y]]))[0]))
        style = int(any(g.distance(p) < 25 for p in lit))
        mine = [parts[i] for i in tree.query(g, predicate="contains")]
        for h, low, floors, first, roof, rise, color, q in mine:
            top = h or (floors * 3.4 if floors else high)
            base = low or (first * 3.4 if first else 0)
            peak = roof in ("pyramidal", "conical", "dome", "onion") and not q.interiors if q.geom_type == "Polygon" else False
            block(n, q, ground, base, top, max(base, top - (rise or min(top - base, 8))) if peak else top, rgb555(color), style)
        left = shapely.difference(g, shapely.union_all([p[-1] for p in mine]).buffer(0.5)) if mine else g
        if not mine or left.area > 0.25 * g.area:
            block(n, left, ground, 0, min(high, 8) if mine else high, min(high, 8) if mine else high, -1, style)
    return np.array([x for n in out for v in n for x in v], np.int16), counts, rest


def height_of(height, floors, area) -> float:
    """Metres; where no height is known homes are about 6 m, larger footprints a little more."""
    h = height or (floors * 3.4 if floors else 0)
    return h if h > 2 else min(11, max(4.5, 3.6 + math.sqrt(max(area, 1)) * 0.16))


def buildings(rows: list, square) -> np.ndarray:
    """Each building as the rectangle that fits it, shrunk to its true area: the tall and the near first."""
    geom = np.array([r[-1] for r in rows], object)
    area = shapely.area(geom)
    high = np.array([height_of(r[0], r[1], q) for r, q in zip(rows, area)], float)
    c = shapely.get_coordinates(shapely.centroid(geom))
    off = np.maximum(np.hypot(c[:, 0] - square[0] * 1000, c[:, 1] - square[1] * 1000), np.hypot(c[:, 0], c[:, 1]) * 0.8)
    keep = np.flatnonzero((area > 45) & (high < 460) & (np.abs(c).max(1) < 32000))
    seen = high[keep] * np.sqrt(area[keep]) / np.maximum(off[keep], 2500)
    keep = keep[np.argsort(-seen)[:a.buildings]]
    boxes = shapely.oriented_envelope(geom[keep])
    out = []
    for i, b in zip(keep, boxes):
        if b.geom_type != "Polygon":
            continue
        p = np.array(b.exterior.coords)[:4]
        u, v = p[1] - p[0], p[2] - p[1]
        w, d = np.hypot(*u), np.hypot(*v)
        if min(w, d) < 3 or max(w, d) > 900:
            continue
        s = math.sqrt(min(1, area[i] / (w * d)))
        m = p.mean(0)
        rot = math.atan2(-u[1], u[0]) % math.pi                                     # the scene's z points south
        out.append((round(m[0]), round(m[1]), max(3, round(w * s)), max(3, round(d * s)), min(32000, round(high[i] * 10)), round(rot * 100)))
    return np.array(out, np.int16)


def close_lights(rows: list, region: str, ref) -> np.ndarray:
    """In the close squares, a lamp every 38 m on alternating sides of every street, and the taxiways' blue edges (class 6)."""
    squares, pts = CLOSE.get(region, []), []
    if not squares:
        return np.zeros((0, 3), np.int16)
    taxi = [(6, r[-1]) for r in extract(region, "taxiways", ref, "class", "base", "infrastructure", squares, "class='taxiway'") if r[-1].geom_type == "LineString"]
    for cls, g in [(list(SPACING).index(r[0]), r[-1]) for r in rows if r[0] in SPACING] + taxi:
        if not any(in_square(np.array(g.centroid.coords[0]), (*q[:2], q[2] + 2)) for q in squares):
            continue
        gap, off = (45, 12) if cls == 6 else (38, [11, 9, 9, 7, 6, 5][cls])
        for i in range(max(1, round(g.length / gap))):
            at = min(g.length, (i + 0.5) * gap)
            p, q = np.array(g.interpolate(at).coords[0]), np.array(g.interpolate(max(0, at - 1)).coords[0])
            u = (p - q) / (np.hypot(*(p - q)) or 1)
            if any(in_square(p, s) for s in squares):
                for side in (-1, 1) if cls == 6 else (1 - 2 * (i % 2),):
                    pts.append((*(p + np.array([-u[1], u[0]]) * off * side) / 2, cls))
    return np.round(pts).astype(np.int16)


def street_lights(rows: list, square, close) -> np.ndarray:
    pts, cls = [], []
    for i, name in enumerate(SPACING):
        lines = np.array([r[-1] for r in rows if r[0] == name], object)
        lines = lines[shapely.length(lines) > 25]
        n = np.maximum(1, (shapely.length(lines) / SPACING[name]).round().astype(int))
        which = np.repeat(np.arange(len(lines)), n)
        step = np.concatenate([(np.arange(k) + 0.5) / k for k in n])
        p = shapely.get_coordinates(shapely.line_interpolate_point(lines[which], step, normalized=True))
        p = p[~np.any([in_square(p, q) for q in close] or [np.zeros(len(p), bool)], 0)]
        pts.append(p)
        cls.append(np.full(len(p), i))
    p, k = np.concatenate(pts), np.concatenate(cls)
    off = np.hypot(p[:, 0] - square[0] * 1000, p[:, 1] - square[1] * 1000)
    # the small streets thin out with distance; the main roads stay
    order = np.argsort(off * np.array([0.35, 0.4, 0.5, 0.65, 1, 1.4])[k])[:a.lights]
    return np.c_[np.round(p[order] / 2), k[order]].astype(np.int16)


def main_roads(rows: list, square) -> list:
    """Motorways near the airport as flat [x, y, ...] in metres, for moving cars."""
    lines = [r[-1] for r in rows if r[0] == "motorway" and r[-1].length > 500]
    lines.sort(key=lambda g: g.centroid.distance(shapely.Point(square[0] * 1000, square[1] * 1000)))
    return [np.round(shapely.get_coordinates(g.simplify(6))).astype(int).ravel().tolist() for g in lines[:260]]


def bridges(rows: list, ref, wet) -> list:
    """Road bridges over water: the deck's line with its height, and the towers of the great suspension bridges."""
    out = []
    k = M_PER_DEG * math.cos(math.radians(ref[0]))
    towers = {n: (deck, top, [((lo - ref[1]) * k, (la - ref[0]) * M_PER_DEG) for la, lo in at]) for n, (deck, top, at) in TOWERS.items()}
    parts: dict = {}
    for cls, name, flags, g in rows:
        if cls not in ("motorway", "trunk", "primary", "secondary"):
            continue
        for f in flags or []:
            if "is_bridge" in f["values"]:
                lo, hi = f.get("between") or (0, 1)
                parts.setdefault((cls, name), []).append(shapely.ops.substring(g, lo, hi, normalized=True))
    for (cls, name), gs in parts.items():
        merged = shapely.line_merge(shapely.union_all(gs))
        for g in getattr(merged, "geoms", [merged]):
            if g.geom_type != "LineString" or g.length < 260:
                continue
            p = shapely.get_coordinates(shapely.line_interpolate_point(g, np.linspace(0, 1, 40), normalized=True))
            if wet(p).mean() < 0.4:
                continue
            near = next((t for t in towers.values() if min(g.distance(shapely.Point(q)) for q in t[2]) < 120), None)
            deck = near[0] if near else min(42, 8 + g.length * 0.018)
            if ref[0] > 47 and name and ("90" in name or "520" in name or "Lacey" in name or "Evergreen Point" in name):
                deck = 7                                                         # Lake Washington's floating bridges
            item = {"line": np.round(shapely.get_coordinates(g.simplify(4))).astype(int).ravel().tolist(), "deck": round(deck),
                    "wide": {"motorway": 24, "trunk": 20}.get(cls, 14)}
            if near:
                item["towers"] = [round(g.project(shapely.Point(q)) / g.length, 4) for q in near[2] if g.distance(shapely.Point(q)) < 200]
                item["top"] = near[1]
            out.append(item)
    return out


import shapely.ops  # noqa: E402  (substring)

for region in a.region or PLACES:
    began = time.time()
    ref, near, mid = PLACES[region]
    far = (mid[0], mid[1], FAR_KM)
    out = Path(a.out) / region
    out.mkdir(parents=True, exist_ok=True)
    data = overture(region, ref)
    print(f"{region}: map data ({time.time() - began:.0f} s)", flush=True)
    h, lake = heights(ref, mid, 2048, 12, data["water"])
    save_heights(out / "height.webp", h, lake)
    save_heights(out / "far-height.webp", *heights(ref, far, 1024, 9, data["water"]))
    print(f"{region}: heights {h.min():.0f} to {h.max():.0f} m ({time.time() - began:.0f} s)", flush=True)

    def sample(p, grid=h):
        side = mid[2] * 1000
        i = np.clip(((mid[1] * 1000 - p[:, 1]) / side + 0.5) * len(grid), 0, len(grid) - 1).astype(int)
        j = np.clip(((p[:, 0] - mid[0] * 1000) / side + 0.5) * len(grid), 0, len(grid) - 1).astype(int)
        return grid[i, j]
    for name, square, n, z, q in (("near", near, 4096, 15, 74), ("mid", mid, 4096, 13, 72), ("far", far, 2048, 10, 72)):
        Image.fromarray(np.clip(mosaic("imagery", ref, square, n, z), 0, 255).astype(np.uint8)).save(out / f"{name}.webp", quality=q, method=6)
    print(f"{region}: photographs ({time.time() - began:.0f} s)", flush=True)
    close = CLOSE.get(region, [])
    for i, square in enumerate(close):
        Image.fromarray(np.clip(mosaic("imagery", ref, square, 4096, 16), 0, 255).astype(np.uint8)).save(out / f"detail-{i}.webp", quality=74, method=6)
    blocks, counts, rest = shapes(data["build"], region, ref, sample)
    if close:
        (out / "shapes.bin").write_bytes(blocks.astype("<i2").tobytes())
    b = buildings(rest, near)
    s = np.concatenate([street_lights(data["roads"], near, close), close_lights(data["roads"], region, ref)])
    (out / "objects.bin").write_bytes(b.astype("<i2").tobytes() + s.astype("<i2").tobytes())
    replay = json.loads((ROOT / "docs" / "assets" / "replay" / f"{region}.json").read_text())
    doc = {"region": region, "ref": ref, "near": near, "mid": mid, "far": far, "buildings": len(b), "lights": len(s),
           "runways": [[v * 10 for v in r] for r in replay["runways"]], "bridges": bridges(data["roads"], ref, lambda p: sample(p) < 0),
           "roads": main_roads(data["roads"], near)}
    if close:
        k = M_PER_DEG * math.cos(math.radians(ref[0]))
        doc["close"] = [{"square": q, "values": c} for q, c in zip(close, counts)]
        doc["wheels"] = [[round((lo - ref[1]) * k), round((la - ref[0]) * M_PER_DEG), r, math.radians(d)] for la, lo, r, d in WHEELS.get(region, [])]
    (out / "scene.json").write_text(json.dumps(doc, separators=(",", ":")))
    print(f"{region}: {len(b)} buildings, {len(s)} lights, {len(doc['bridges'])} bridges, "
          f"{sum(p.stat().st_size for p in out.iterdir()) / 1e6:.1f} MB ({time.time() - began:.0f} s)", flush=True)
