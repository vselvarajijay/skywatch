"""Build the embedded Dulles layout from FAA polygons and OpenStreetMap ways."""
import argparse
import concurrent.futures
import json
import math
from pathlib import Path
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
FAA = "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/AM_"
MAP = "https://www.openstreetmap.org/api/0.6/map"
BOUNDS = [-77.506, 38.916, -77.414, 38.986]
ROAD_TILES = [
    (-77.477, 38.935, -77.455, 38.967), (-77.455, 38.935, -77.439, 38.950),
    (-77.455, 38.950, -77.439, 38.967), (-77.439, 38.935, -77.423, 38.967),
]
# Interior points keep terminal identification independent of an FAA OBJECTID.
TERMINALS = [
    ("main", "Main Terminal", -77.4478, 38.95265, 8),
    ("ab", "Concourses A and B", -77.4485, 38.94868, 15),
    ("cd", "Concourses C and D", -77.4510, 38.94545, 12),
    ("e", "Concourse E", -77.4427, 38.94260, 19),
]
LANDMARKS = [
    ("main", "Main Terminal", -77.44780, 38.95280),
    ("a", "Concourse A", -77.44361, 38.94871), ("b", "Concourse B", -77.45124, 38.94878),
    ("c", "Concourse C", -77.44362, 38.94535), ("d", "Concourse D", -77.45157, 38.94547),
    ("e", "Concourse E", -77.44272, 38.94268),
    ("tower", "Air traffic control tower", -77.448705, 38.939091),
    ("historic-tower", "Historic control tower", -77.447815, 38.951985),
    ("ramp-tower", "Ramp tower", -77.447868, 38.948437),
]


def download(cache, file, url):
    path = cache / file
    if not path.exists():
        request = urllib.request.Request(url, headers={"User-Agent": "OpenFlightPath/1.0 (airport cartography)"})
        with urllib.request.urlopen(request, timeout=60) as response:
            content = response.read()
        path.write_bytes(content)
    return path


def coordinate(x, y):
    return [round(x, 6), round(y, 6)]


def inside(point, ring):
    x, y = point
    is_inside = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y) and x < ax + (y-ay)*(bx-ax)/(by-ay):
            is_inside = not is_inside
    return is_inside


def trimmed(line, tolerance=.55):
    """Douglas–Peucker in local metres. GeoJSON rings remain explicitly closed."""
    dx = (line[-1][0]-line[0][0])*86600
    dy = (line[-1][1]-line[0][1])*111100
    length2 = dx*dx + dy*dy
    far, split = 0, 0
    for i, (lon, lat) in enumerate(line[1:-1], 1):
        x, y = (lon-line[0][0])*86600, (lat-line[0][1])*111100
        t = max(0, min(1, (x*dx+y*dy)/length2)) if length2 else 0
        distance = math.hypot(x-t*dx, y-t*dy)
        if distance > far:
            far, split = distance, i
    if far <= tolerance:
        return [line[0], line[-1]]
    return trimmed(line[:split+1], tolerance)[:-1] + trimmed(line[split:], tolerance)


def faa_features(cache, layer):
    query = urllib.parse.urlencode(dict(where="FAA_ID='IAD'", outFields="*", returnGeometry="true",
                                        outSR=4326, geometryPrecision=6, f="json"))
    url = FAA + layer + "/FeatureServer/0/query?" + query
    data = json.loads(download(cache, layer+".json", url).read_bytes())
    if data.get("exceededTransferLimit") or not data.get("features"):
        raise ValueError(f"Incomplete {layer} response")
    result = []
    for item in data["features"]:
        attrs = item["attributes"]
        name = attrs.get("RWY_ID") or attrs.get("DESIGNATOR") or ""
        rings = [trimmed(ring) for ring in item["geometry"]["rings"]]
        rings = [ring for ring in rings if len(ring) >= 4 and ring[0] == ring[-1]]
        if not rings:
            continue
        feature = dict(kind=layer.lower(), name="" if name == "UNK" else name, rings=rings)
        if layer == "Building":
            feature["heightM"] = 7
            for id_, title, lon, lat, height in TERMINALS:
                if inside([lon, lat], rings[0]):
                    feature.update(id=id_, kind="terminal", name=title, heightM=height)
                    break
        result.append(feature)
    return result


def osm_data(cache):
    nodes, ways = {}, {}
    for i, bounds in enumerate(ROAD_TILES):
        url = MAP + "?bbox=" + ",".join(map(str, bounds))
        tree = ET.parse(download(cache, f"map{i}.xml", url))
        for n in tree.findall("node"):
            nodes[n.get("id")] = coordinate(float(n.get("lon")), float(n.get("lat")))
        for way in tree.findall("way"):
            ways[way.get("id")] = ({t.get("k"): t.get("v") for t in way.findall("tag")},
                                   [nd.get("ref") for nd in way.findall("nd")])
    return nodes, ways


def osm_features(cache, buildings):
    nodes, ways = osm_data(cache)
    features, bridges = [], []
    for id_, (tags, refs) in sorted(ways.items()):
        points = [nodes[ref] for ref in refs]
        if len(points) < 2 or not all(BOUNDS[0] <= x <= BOUNDS[2] and BOUNDS[1] <= y <= BOUNDS[3] for x, y in points):
            continue
        name = tags.get("name", "")
        if tags.get("aeroway") == "jet_bridge":
            bridges.append(dict(name=tags.get("ref", ""), path=trimmed(points)))
        elif tags.get("highway") in {"primary", "secondary", "tertiary", "motorway", "unclassified", "trunk",
                                      "primary_link", "secondary_link", "tertiary_link", "motorway_link", "service", "residential"}:
            if tags.get("service") in {"parking_aisle", "driveway"} or tags.get("area") == "yes" or tags.get("tunnel") == "yes":
                continue
            features.append(dict(kind="road", name=name, rings=[trimmed(points, .9)], roadClass=tags["highway"]))
        elif tags.get("building") and tags.get("building") not in {"roof", "no", "construction"} and points[0] == points[-1]:
            if tags.get("man_made") == "tower":
                continue
            # FAA airport footprints take precedence; OSM adds the surrounding hangars,
            # station, garages and support buildings absent from the diagram dataset.
            lon = (min(p[0] for p in points) + max(p[0] for p in points))/2
            lat = (min(p[1] for p in points) + max(p[1] for p in points))/2
            if any(inside([lon, lat], b["rings"][0]) or any(inside(q, b["rings"][0]) for q in points[::4]) for b in buildings):
                continue
            if tags.get("aeroway") == "terminal":
                continue
            ring = trimmed(points)
            if len(ring) < 4:
                continue
            try:
                height = float(tags.get("height") or 3.4 * float(tags.get("building:levels") or 2))
            except ValueError:
                height = 7
            features.append(dict(kind="building", name=name, rings=[ring], heightM=round(min(56, max(3, height)), 1)))
    return features, bridges


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path.home()/".cache"/"flightpath"/"iad-layout")
    parser.add_argument("--output", type=Path, default=ROOT/"data"/"build"/"iad-layout.json")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        layers = list(pool.map(lambda layer: faa_features(args.cache, layer), ["Runway", "Taxiway", "Apron", "Building"]))
    features = [f for layer in layers for f in layer]
    extra, bridges = osm_features(args.cache, layers[-1])
    assert {f.get("id") for f in layers[-1]} >= {"main", "ab", "cd", "e"}, "Check new FAA terminal footprints"
    landmark_heights = {"main": 20, "a": 15, "b": 15, "c": 12, "d": 12, "e": 19,
                        "tower": 99, "historic-tower": 58.8, "ramp-tower": 30}
    layout = dict(bbox=BOUNDS, landmarks=[dict(id=i, name=n, lon=x, lat=y, heightM=landmark_heights[i]) for i, n, x, y in LANDMARKS],
                  features=features+extra, jetways=bridges,
                  sources=[{"name": "FAA AIS Airport Diagram polygons", "url": "https://adds-faa.opendata.arcgis.com/"},
                           {"name": "© OpenStreetMap contributors (ODbL)", "url": "https://www.openstreetmap.org/copyright"},
                           {"name": "MWAA airport and terminal maps", "url": "https://www.flydulles.com/travel-information/airport-and-terminal-maps"}])
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(layout, ensure_ascii=False, separators=(",", ":"))+"\n")
    print(f"{args.output}: {len(layout['features'])} features, {len(bridges)} passenger boarding bridges")


if __name__ == "__main__":
    main()
