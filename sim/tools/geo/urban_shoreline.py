"""Replace generalized Bay county land polygons with TIGER/Line land minus area water."""

import argparse
import json
from pathlib import Path
from urllib.request import urlopen

from osgeo import ogr


TIGER = 'https://www2.census.gov/geo/tiger/TIGER2025'
BAY = {
    '06001': 'Alameda', '06013': 'Contra Costa', '06041': 'Marin',
    '06055': 'Napa', '06075': 'San Francisco', '06081': 'San Mateo',
    '06085': 'Santa Clara', '06095': 'Solano', '06097': 'Sonoma',
}


def source(cache, layer, filename):
    path = cache / filename
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        with urlopen(f'{TIGER}/{layer}/{filename}', timeout=90) as response:
            raw = response.read()
        path.write_bytes(raw)
    return ogr.Open('/vsizip/' + str(path.resolve()))


def polygons(geometry):
    if geometry.GetGeometryName() == 'POLYGON':
        yield geometry
    elif geometry.GetGeometryName() in ('MULTIPOLYGON', 'GEOMETRYCOLLECTION'):
        for index in range(geometry.GetGeometryCount()):
            yield from polygons(geometry.GetGeometryRef(index))


def refine_land(geo, cache):
    """Keep original geography beyond the Bay and preserve islands and lake holes."""
    ogr.UseExceptions()
    shapes = [(p, n) for p, n in zip(geo['land'], geo['landCounties']) if n not in BAY.values()]
    w, s, e, n = geo['bbox']
    frame = ogr.CreateGeometryFromWkt(f'POLYGON (({w} {s},{e} {s},{e} {n},{w} {n},{w} {s}))')
    counties = source(cache, 'COUNTY', 'tl_2025_us_county.zip')
    county_layer = counties.GetLayer(0)
    county_layer.SetAttributeFilter("STATEFP = '06'")
    for feature in county_layer:
        fips = feature.GetField('GEOID')
        if fips not in BAY:
            continue
        water = source(cache, 'AREAWATER', f'tl_2025_{fips}_areawater.zip')
        wet = ogr.Geometry(ogr.wkbMultiPolygon)
        for body in water.GetLayer(0):
            for part in polygons(body.GetGeometryRef().MakeValid()):
                wet.AddGeometry(part)
        boundary = feature.GetGeometryRef().MakeValid().Intersection(frame)
        land = boundary.Difference(wet.UnionCascaded()).SimplifyPreserveTopology(.00006)
        for part in polygons(land):
            if part.IsEmpty() or part.GetArea() < 3e-9:
                continue
            rings = []
            for i in range(part.GetGeometryCount()):
                ring = [[round(x, 6), round(y, 6)] for x, y, *_ in part.GetGeometryRef(i).GetPoints()]
                rings.append(ring)
            shapes.append((rings, BAY[fips]))
    if not set(BAY.values()).issubset({name for _, name in shapes}):
        raise ValueError('Incomplete Bay county land extraction')
    geo['land'] = [geom for geom, _ in shapes]
    geo['landCounties'] = [name for _, name in shapes]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('geography', type=Path, help='prepared geo.json to refine in place')
    parser.add_argument('cache', type=Path, help='local TIGER shapefile download directory')
    args = parser.parse_args()
    geo = json.loads(args.geography.read_bytes())
    refine_land(geo, args.cache)
    args.geography.write_text(json.dumps(geo, ensure_ascii=False, separators=(',', ':')) + '\n')
