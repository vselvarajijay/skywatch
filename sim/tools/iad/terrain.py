"""Sample Terrarium elevations for the Dulles regional view and airfield inset."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import gzip
import io
import json
import math
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'data/build'
BOUNDS = (-78.55, 38.14, -76.35, 39.75)
FINE = (-77.535, 38.89, -77.385, 39.005)
SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium'


def merc(lat):
    return math.degrees(math.asinh(math.tan(math.radians(lat))))


def relief(bounds, zoom, width, cache, apron):
    west, south, east, north = bounds
    world = 256 * 2 ** zoom
    left, right = [(lon + 180) * world / 360 for lon in [west, east]]
    top, bottom = [(180 - merc(lat)) * world / 360 for lat in [north, south]]
    height = 1 + round((width - 1) * (bottom - top) / (right - left))
    dx, dy = (right-left)/(width-1), (bottom-top)/(height-1)
    x0, x1 = math.floor((left-dx)/256), math.floor((right+dx)/256)
    y0, y1 = math.floor((top-dy)/256), math.floor((bottom+dy)/256)
    mosaic = np.empty(((y1-y0+1)*256, (x1-x0+1)*256), dtype='float32')

    def tile(xy):
        x, y = xy
        path = cache / f'{zoom}-{x}-{y}.png'
        if not path.exists():
            with urlopen(f'{SOURCE}/{zoom}/{x}/{y}.png', timeout=40) as stream:
                payload = stream.read()
            with Image.open(io.BytesIO(payload)) as check:
                check.verify()
            path.write_bytes(payload)
        with Image.open(path) as image:
            rgb = np.asarray(image.convert('RGB'), dtype=np.float32)
        row, col = (y-y0)*256, (x-x0)*256
        mosaic[row:row+256, col:col+256] = np.maximum(0, rgb[:,:,0]*256+rgb[:,:,1]+rgb[:,:,2]/256-32768)

    with ThreadPoolExecutor(10) as pool:
        list(pool.map(tile, [(x,y) for y in range(y0, y1+1) for x in range(x0, x1+1)]))
    box = (left-dx/2-x0*256, top-dy/2-y0*256, right+dx/2-x0*256, bottom+dy/2-y0*256)
    grid = np.array(Image.fromarray(mosaic).resize((width,height), Image.Resampling.BILINEAR, box=box))
    # Surface reports and airfield structures share the published airport datum.
    # Grade only the pavement envelope; feather its perimeter into the surveyed DEM.
    envelope = Image.new('L', (width, height))
    pixels = [((lon-west)*(width-1)/(east-west), (merc(north)-merc(lat))*(height-1)/(merc(north)-merc(south))) for lon,lat in apron]
    ImageDraw.Draw(envelope).polygon(pixels, fill=255)
    metres = (east-west)*111320*math.cos(math.radians((north+south)/2))/(width-1)
    grow = 2*max(1,round(90/metres))+1
    fill = np.maximum(np.asarray(envelope), np.asarray(envelope.filter(ImageFilter.MaxFilter(grow)).filter(ImageFilter.GaussianBlur(100/metres)))) / 255
    grid += fill * (312 * .3048 - grid)
    values = np.rint(grid).astype('<i2')
    delta = values.copy()
    delta[:,1:] -= values[:,:-1]
    result = dict(width=width, height=height, west=west, east=east, northMerc=merc(north), southMerc=merc(south),
                  encoding='int16le-row-delta-base64', units='metres', elevations=base64.b64encode(delta.tobytes()).decode(),
                  source=f'Mapzen Terrain Tiles, Terrarium z{zoom}', sourceTemplate=f'{SOURCE}/{zoom}/{{x}}/{{y}}.png')
    return result, values, metres


def pavement_hull():
    from osgeo import ogr
    fields = json.loads((OUT/'iad-layout.json').read_bytes())['features']
    points = ogr.Geometry(ogr.wkbMultiPoint)
    for feature in fields:
        if feature['kind'] not in {'runway','taxiway','apron'}:
            continue
        for lon, lat in feature['rings'][0]:
            pt = ogr.Geometry(ogr.wkbPoint)
            pt.AddPoint_2D(lon, lat)
            points.AddGeometry(pt)
    hull = points.ConvexHull()
    return hull.GetGeometryRef(0).GetPoints()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=ROOT/'.cache/terrarium')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    apron = pavement_hull()
    for name, bounds, zoom, width in [('iad-relief', BOUNDS, 10, 901), ('iad-relief-detail', FINE, 12, 441)]:
        meta, grid, metres = relief(bounds, zoom, width, args.cache, apron)
        (OUT/(name+'.json.gz')).write_bytes(gzip.compress(json.dumps(meta,separators=(',',':')).encode(), compresslevel=9, mtime=0))
        print(name, grid.shape, int(grid.min()), int(grid.max()), flush=True)
        if name == 'iad-relief':
            dy, dx = np.gradient(grid.astype('float32'), metres)
            shade = (128+105*np.tanh((dy+dx)*3.2)).astype('uint8')
            Image.fromarray(shade).save(OUT/'iad-hillshade.webp', 'WEBP', quality=65, method=6)
