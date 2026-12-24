"""Create the Dulles regional map from Census TIGER/Line roads, water and places."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
import gzip
import io
import json
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile
from osgeo import ogr
from terrain import BOUNDS, ROOT, OUT
from roads import road_tiles

ogr.UseExceptions()
TIGER = 'https://www2.census.gov/geo/tiger'
PLACES = 'https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_place_national.zip'
WEST, SOUTH, EAST, NORTH = BOUNDS


def load(cache, url):
    file = cache / url.rsplit('/', 1)[1]
    if not file.exists():
        request = Request(url, headers={'User-Agent': 'OpenFlightPath historical replay'})
        with urlopen(request, timeout=60) as stream:
            value = stream.read()
        with ZipFile(io.BytesIO(value)) as check:
            if check.testzip():
                raise ValueError(f'Invalid archive: {url}')
        file.write_bytes(value)
    return file


def features(file, fields):
    data = ogr.Open('/vsizip/'+str(file.resolve()))
    layer = data.GetLayer()
    layer.SetSpatialFilterRect(*BOUNDS)
    for feat in layer:
        yield [feat.GetField(key) for key in fields], feat.GetGeometryRef().Clone()


def shapes(geom, name):
    if geom.GetGeometryName() == name:
        yield geom
    elif geom.GetGeometryName().startswith('MULTI') or geom.GetGeometryName() == 'GEOMETRYCOLLECTION':
        for sub in geom:
            yield from shapes(sub, name)


def coords(line):
    return [[round(x,5),round(y,5)] for x,y,*_ in line.GetPoints()]


def build(cache):
    outline = ogr.CreateGeometryFromWkt(f'POLYGON (({WEST} {SOUTH},{EAST} {SOUTH},{EAST} {NORTH},{WEST} {NORTH},{WEST} {SOUTH}))')
    counties = load(cache, TIGER + '/GENZ2024/shp/cb_2024_us_county_500k.zip')
    codes = sorted(attrs[0] for attrs, geom in features(counties, ['GEOID']) if geom.Intersects(outline))
    water_urls = [TIGER+f'/TIGER2025/AREAWATER/tl_2025_{code}_areawater.zip' for code in codes]
    states = sorted({code[:2] for code in codes})
    road_urls = [TIGER+f'/TIGER2025/PRISECROADS/tl_2025_{state}_prisecroads.zip' for state in states]
    with ThreadPoolExecutor(10) as pool:
        paths = list(pool.map(lambda url: load(cache, url), [*water_urls,*road_urls,PLACES]))
    waters = ogr.Geometry(ogr.wkbMultiPolygon)
    for file in paths[:len(codes)]:
        for (area, group), poly in features(file, ['AWATER','MTFCC']):
            if area < 28000 or group=='H2030':
                continue
            if not poly.IsValid():
                poly = poly.MakeValid()
            g = poly.Intersection(outline).SimplifyPreserveTopology(.00016)
            for part in shapes(g, 'POLYGON'):
                if part.GetArea() > .000002:
                    waters.AddGeometry(part)
    land = outline.Difference(waters.UnionCascaded())
    rings = [[coords(ring) for ring in poly] for poly in shapes(land, 'POLYGON')]
    roads = []
    for file in paths[len(codes):-1]:
        for (name, code), shape in features(file, ['FULLNAME','MTFCC']):
            for line in shapes(shape.Intersection(outline),'LINESTRING'):
                path = coords(line.Simplify(.0003))
                if len(path)>1:
                    roads.append((0 if code == 'S1100' else 1,name or '',path))
    city_names = {'Washington','Reston','Herndon','Sterling','Ashburn','Leesburg','Chantilly','Centreville',
                  'Manassas','Fairfax','Arlington','Alexandria','Frederick','Winchester','Rockville','Baltimore',
                  'Silver Spring','Front Royal','Fredericksburg','Martinsburg','Warrenton','Poolesville'}
    cities = []
    with ZipFile(paths[-1]) as z:
        content = z.read(z.namelist()[0]).decode('utf-8-sig', errors='replace')
        for row in csv.DictReader(content.splitlines(), delimiter='|'):
            fields = {k.strip():v.strip() for k,v in row.items()}
            lon, lat = float(fields['INTPTLONG']), float(fields['INTPTLAT'])
            name = fields['NAME'].rsplit(' ',1)[0]
            if name=='Washington' and fields['USPS']!='DC':
                continue
            if name in city_names and WEST<=lon<=EAST and SOUTH<=lat<=NORTH:
                cities.append(dict(name=name, lon=lon, lat=lat))
    tiles = road_tiles(roads)
    (OUT/'iad-roads.json.gz').write_bytes(gzip.compress(json.dumps(tiles,separators=(',',':')).encode(),mtime=0))
    data = dict(bbox=BOUNDS, roads=[path for kind, _, path in roads if kind==0], cities=cities, land=rings,
                sources=['2025 Census TIGER/Line area water and primary/secondary roads',
                         '2025 Census Gazetteer places'], sourceURL='https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html')
    (OUT/'iad-geography.json.gz').write_bytes(gzip.compress(json.dumps(data,separators=(',',':')).encode(),mtime=0))
    print(f'Dulles basemap: {len(codes)} counties, {len(roads)} road sections, {len(cities)} place labels.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=ROOT/'.cache/iad-geography')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    build(args.cache)
