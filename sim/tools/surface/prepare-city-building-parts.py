"""Extract Overture building parts from the same z14 PMTiles as the city footprints.

Use the optional tools/requirements.txt dependencies and the original Overture
2026-11-18.0 regional PMTiles extract. The second input is the public DataSF
Building Footprints GeoJSON export (ynuv-fyni, PDDL 1.0). Request the full
survey with https://data.sfgov.org/resource/ynuv-fyni.geojson and query
parameters $select=shape,hgt_mediancm, $limit=200000, and
$where=shape is not null and hgt_mediancm is not null.
"""
import argparse
from collections import Counter, defaultdict
import gzip
import json
import math
from pathlib import Path

from mapbox_vector_tile.Mapbox import vector_tile_pb2
from pmtiles.reader import MmapSource, all_tiles
from shapely import intersection, make_valid, union_all
from shapely.geometry import Polygon, shape
from shapely.strtree import STRtree
from shapely.geometry.polygon import orient


def properties(layer, feature, values):
    return {layer.keys[k]: values[v] for k, v in zip(feature.tags[::2], feature.tags[1::2])}


def coordinates(feature):
    rings = []
    x = y = index = 0
    coords = feature.geometry
    while index < len(coords):
        op, count = coords[index] & 7, coords[index] >> 3
        index += 1
        if op == 7:
            continue
        if op not in (1, 2):
            raise ValueError(f'Unexpected polygon command {op}')
        for _ in range(count):
            a, b = coords[index], coords[index + 1]
            index += 2
            x += (a >> 1) ^ -(a & 1)
            y += (b >> 1) ^ -(b & 1)
            if op == 1:
                rings.append([])
            rings[-1].append((x, y))
    return [ring for ring in rings if len(ring) >= 3]


def polygon(rings):
    shells = []
    for ring in rings:
        area = sum(a*d-b*c for (a,b), (c,d) in zip(ring, ring[1:]+ring[:1]))
        if area > 0:
            shells.append([ring])
        elif area < 0 and shells:
            shells[-1].append(ring)
    shapes = [make_valid(Polygon(ext, holes)) for ext, *holes in shells]
    return union_all(shapes)


def exterior_and_holes(shape):
    """Snap back to the source grid and retain MVT's screen-space winding."""
    if shape.geom_type == 'Polygon' and shape.area >= 4:
        shape = orient(shape, sign=1)
        rings = []
        for ring in (shape.exterior, *shape.interiors):
            points = [(round(x), round(y)) for x, y in list(ring.coords)[:-1]]
            if len(set(points)) < 3:
                if not rings:
                    return
                continue
            rings.append([v for point in points for v in point])
        yield rings
    elif hasattr(shape, 'geoms'):
        for part in shape.geoms:
            yield from exterior_and_holes(part)


def extract_parts(layer):
    by_parent = defaultdict(list)
    values = [v.ListFields()[0][1] for v in layer.values]
    for feature in layer.features:
        prop = properties(layer, feature, values)
        if prop.get('is_underground') or feature.type != 3:
            continue
        # Source OSM height and building:levels include any skipped lower floors.
        # Accept floating parts only if their source defines this vertical convention.
        source = prop.get('@height_source')
        base = max(0, prop.get('min_height') or 3.1 * (prop.get('min_floor') or 0))
        height = prop.get('height')
        if base and height and source not in ('OpenStreetMap', 'osm', 'OpenStreetMap contributors'):
            continue
        top = height or 3.1 * (prop.get('num_floors') or 0)
        if not base + 1 <= top <= 400:
            continue
        geometry = polygon(coordinates(feature))
        if geometry.area >= 4:
            by_parent[prop['building_id']].append((base, top, geometry, bool(height)))
    return by_parent


def tile_models(layers, counts):
    by_parent = extract_parts(layers['building_part'])
    models = {}
    layer = layers['building']
    values = [v.ListFields()[0][1] for v in layer.values]
    for f in layer.features:
        p = properties(layer, f, values)
        parts = by_parent.get(p.get('id'))
        if not parts or f.type != 3 or p.get('is_underground'):
            continue
        # The two dedicated tapered landmark models preserve their roof profiles.
        if p.get('@name') in ('Salesforce Tower','Transamerica Pyramid'):
            continue
        rings = coordinates(f)
        parent = polygon(rings)
        if parent.is_empty or parent.area < 4:
            continue
        left, top, right, bottom = parent.bounds
        if min(left, top) < 0 or max(right, bottom) >= 4096:
            continue  # Parent and its parts must be present in this source tile.
        raw_parts = []
        for low, high, geom, has_height in parts:
            clipped = intersection(parent, geom, grid_size=1)
            if clipped.area > 4:
                raw_parts.append((low, high, clipped, has_height))
        if not raw_parts:
            continue
        # At least two different elevations must be mapped, or a distinct higher wing
        # must rise above a parent with its own reported height.
        tallest = max(high for _, high, _, _ in raw_parts)
        parent_height = p.get('height')
        higher_wing = parent_height and tallest > parent_height + 4
        levels = {round(h) for _,h,_,_ in raw_parts}
        if len(levels) < 2 and not higher_wing and not any(low for low,_,_,_ in raw_parts):
            continue
        covered = union_all([geom for _, _, geom, _ in raw_parts], grid_size=1)
        if covered.area < parent.area * .83 and not higher_wing:
            continue
        # Preserve courtyards and uncovered wings. Use the stored parent's height
        # and style for residual pieces, indicated by a zero height in the output.
        remainder = parent.difference(covered)
        if remainder.area > parent.area * .03 and not parent_height:
            continue
        model = []
        flags = Counter()
        for low, high, geom, has_height in raw_parts:
            for contours in exterior_and_holes(geom):
                model.append([round(low * 2), round(high * 2), contours])
                flags['reportedHeight' if has_height else 'floorEstimate'] += 1
                flags['raised'] += int(low > 0)
        for contours in exterior_and_holes(remainder):
            model.append([0, 0, contours])
        if not model:
            continue
        # Match even when the parent is present in both detailed and overview tiles.
        models[footprint_key(rings)] = model
        counts.update(flags)
        counts['parents'] += 1
    return models


def footprint_key(rings):
    xs,ys = zip(*(point for ring in rings for point in ring))
    return ','.join(map(str,[min(xs),min(ys),max(xs),max(ys),*rings[0][0]]))


class SurveyHeights:
    """Use DataSF median roof heights only for matching buildings with no Overture height or floor count."""

    def __init__(self, path):
        shapes = []
        self.heights = []
        with path.open() as input_file:
            survey = json.load(input_file)
        for feature in survey['features']:
            metres = float(feature['properties']['hgt_mediancm']) / 100
            if not 2 <= metres <= 350:
                continue
            poly = shape(feature['geometry'])
            if poly.is_empty or not poly.is_valid:
                continue
            shapes.append(poly)
            self.heights.append(metres)
        self.index = STRtree(shapes)

    @staticmethod
    def covers(x, y):
        # Restrict I/O to the SF peninsula and Treasure Island.
        west = x / 16384 * 360 - 180
        north = math.degrees(math.atan(math.sinh(math.pi*(1-y/8192))))
        return -122.55 <= west <= -122.34 and 37.70 <= north <= 37.85

    def match_tile(self, layer, tx, ty):
        values = [v.ListFields()[0][1] for v in layer.values]
        heights = {}
        for f in layer.features:
            p = properties(layer, f, values)
            if f.type != 3 or p.get('is_underground') or (p.get('height') or 0) > 0 or (p.get('num_floors') or 0) > 0:
                continue
            rings = coordinates(f)
            if not rings:
                continue
            key = footprint_key(rings)
            # Geographic areas here are used only as local overlap ratios.
            outlines = []
            for ring in rings:
                outlines.append([((tx+x/4096)/16384*360-180,
                                  math.degrees(math.atan(math.sinh(math.pi*(1-(ty+y/4096)/8192)))))
                                 for x,y in ring])
            # MVT's positive outer winding reverses when mapped into latitude.
            footprint = polygon([list(reversed(ring)) for ring in outlines])
            if footprint.is_empty or footprint.area <= 0:
                continue
            best = .8
            for i in self.index.query(footprint):
                other = self.index.geometries[i]
                if not .8 * footprint.area <= other.area <= footprint.area / .8:
                    continue
                overlap = footprint.intersection(other).area
                score = overlap / (footprint.area + other.area - overlap)
                if score >= best:
                    best = score
                    heights[key] = round(self.heights[i] * 2)
        return heights


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('pmtiles', type=Path)
    args.add_argument('--sf-lidar', required=True, type=Path, help='DataSF ynuv-fyni GeoJSON with shape and hgt_mediancm')
    args.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[2] / 'data/build/city-building-parts.json.gz')
    args = args.parse_args()
    counts = Counter()
    tiles = {}
    lidar = {}
    survey = SurveyHeights(args.sf_lidar)
    with args.pmtiles.open('rb') as f:
        for (z, x, y), encoded in all_tiles(MmapSource(f)):
            if z != 14:
                continue
            raw = gzip.decompress(encoded)
            if not survey.covers(x, y) and b'building_part' not in raw:
                continue
            layers = {l.name:l for l in vector_tile_pb2.tile.FromString(raw).layers}
            if 'building' in layers and survey.covers(x, y):
                matched = survey.match_tile(layers['building'], x, y)
                if matched:
                    lidar[f'{x}-{y}'] = matched
                    counts['lidarHeights'] += len(matched)
            if 'building_part' not in layers or 'building' not in layers:
                continue
            models = tile_models(layers, counts)
            if models:
                tiles[f'{x}-{y}'] = models
    result = dict(release='2026-11-18.0', attribution='Overture Maps Foundation and OpenStreetMap contributors, ODbL 1.0',
                  source='https://docs.overturemaps.org/schema/reference/buildings/building_part/', counts=counts, tiles=tiles,
                  heightSource='https://data.sf.gov/d/ynuv-fyni', heightLicense='City and County of San Francisco, PDDL 1.0',
                  lidar=lidar)
    args.output.write_bytes(gzip.compress(json.dumps(result,separators=(',', ':')).encode(),mtime=0))
    print(dict(counts), len(tiles), 'tiles,', args.output.stat().st_size, 'compressed bytes')


if __name__ == '__main__':
    main()
