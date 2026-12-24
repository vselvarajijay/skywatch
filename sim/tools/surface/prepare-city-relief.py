"""Build the Central Bay DEM inset from native Mapzen Terrarium pixel centers."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import gzip
import io
import json
import math
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
WEST, SOUTH, EAST, NORTH = -122.70, 37.13, -121.60, 37.98
ZOOM = 12
WORLD = 256 * 2**ZOOM
SOURCE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"


def merc(lat):
    return math.degrees(math.asinh(math.tan(math.radians(lat))))


def pixel(lon, lat):
    return (lon + 180) * WORLD / 360, (180 - merc(lat)) * WORLD / 360


def base_heights():
    with ZipFile(ROOT / 'bay-airspace-data.zip') as bundle:
        base = json.loads(gzip.decompress(bundle.read('scenery/relief.json.gz')))
    deltas = np.frombuffer(base64.b64decode(base.pop('elevations')), '<i2')
    return base, np.cumsum(deltas.reshape(base['height'], base['width']), axis=1, dtype=np.int16)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=ROOT / '.cache/terrarium')
    parser.add_argument('--output', type=Path, default=ROOT / 'data/build/city-relief.json.gz')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    x0, y0 = map(math.floor, pixel(WEST, NORTH))
    x1, y1 = map(math.ceil, pixel(EAST, SOUTH))
    width, height = x1-x0, y1-y0
    heights = np.empty((height, width), dtype='<i2')
    tiles = [(x,y) for y in range(y0//256, (y1-1)//256+1) for x in range(x0//256, (x1-1)//256+1)]

    def decode(tile):
        x, y = tile
        cached = args.cache / f'{ZOOM}-{x}-{y}.png'
        if cached.exists():
            raw = cached.read_bytes()
        else:
            with urlopen(f'{SOURCE}/{ZOOM}/{x}/{y}.png', timeout=30) as response:
                raw = response.read()
        with Image.open(io.BytesIO(raw)) as image:
            rgb = np.asarray(image.convert('RGB'), dtype=np.float32)
        if rgb.shape != (256,256,3):
            raise ValueError(f'Unexpected elevation tile at {x}/{y}')
        if not cached.exists():
            cached.write_bytes(raw)
        meters = np.rint(np.maximum(0,rgb[:,:,0]*256 + rgb[:,:,1] + rgb[:,:,2]/256 - 32768)).astype('<i2')
        left, top = max(x0,256*x), max(y0,256*y)
        right, bottom = min(x1,256*(x+1)), min(y1,256*(y+1))
        heights[top-y0:bottom-y0,left-x0:right-x0] = meters[top-256*y:bottom-256*y,left-256*x:right-256*x]

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(decode, tiles))

    # Align the sample positions to pixel centers. Fade into the original grid
    # over 32 samples (~960 metres) to join resolutions without a vertical step.
    lon = (np.arange(x0,x1)+.5)*360/WORLD - 180
    northing = 180-(np.arange(y0,y1)+.5)*360/WORLD
    base, coarse = base_heights()
    u = (lon-base['west'])*(base['width']-1)/(base['east']-base['west'])
    v = (base['northMerc']-northing)*(base['height']-1)/(base['northMerc']-base['southMerc'])
    ix, iy = u.astype(int), v.astype(int)
    fx, fy = u-ix, v-iy
    xedge = np.minimum(np.arange(width), np.arange(width)[::-1])
    for y in range(height):
        weight = np.clip(np.minimum(xedge,min(y,height-1-y))/32., 0, 1)
        weight *= weight*(3-2*weight)
        top = coarse[iy[y],ix]*(1-fx) + coarse[iy[y],ix+1]*fx
        bottom = coarse[iy[y]+1,ix]*(1-fx) + coarse[iy[y]+1,ix+1]*fx
        old = top*(1-fy[y]) + bottom*fy[y]
        heights[y] = np.rint(old + (heights[y]-old)*weight)
    heights[:,1:] = heights[:,1:] - heights[:,:-1]
    # Most adjacent 30 m samples differ by only a few metres. Reserve -128
    # for a literal 16-bit delta so the inflated payload uses one byte per
    # ordinary sample and still preserves steep cliffs and row starts exactly.
    flat = heights.ravel()
    large = np.flatnonzero((flat <= -128) | (flat > 127))
    packed = bytearray()
    last = 0
    for pos in large:
        packed.extend(flat[last:pos].astype('i1').tobytes())
        packed.extend(b'\x80' + flat[pos:pos+1].tobytes())
        last = pos+1
    packed.extend(flat[last:].astype('i1').tobytes())
    grid = dict(width=width,height=height,west=lon[0],east=lon[-1],northMerc=northing[0],southMerc=northing[-1],
                elevations=base64.b64encode(packed).decode(),units='metres',
                encoding='int8-row-delta-with-int16le-escape',source=f'Mapzen Terrain Tiles, Terrarium z{ZOOM}',
                sourceTemplate=f'{SOURCE}/{ZOOM}/{{x}}/{{y}}.png',edgeBlendCells=32)
    raw = json.dumps(grid,separators=(',',':')).encode()
    args.output.write_bytes(gzip.compress(raw,compresslevel=6,mtime=0))
    print(f'{width} × {height} grid from {len(tiles)} tiles; {args.output.stat().st_size:,} bytes')


if __name__ == '__main__':
    main()
