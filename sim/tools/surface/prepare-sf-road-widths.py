"""Match San Francisco MTA blockface curb lines to the replay's Census street centerlines."""
import argparse
import base64
from collections import defaultdict
from datetime import datetime, timezone
import gzip
from hashlib import sha256
import json
import math
from pathlib import Path
from statistics import median
from urllib.request import urlopen
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[2]
SOURCE = 'https://data.sfgov.org/resource/pep9-66vw.json?%24select=shape%2Cglobalid&%24order=globalid&%24limit=50000'
CELL = 60
DEGREE = 111319.49
LON_SCALE = DEGREE * math.cos(math.radians(37.77))


def metric(lon, lat):
    return (lon + 122.45) * LON_SCALE, (lat - 37.77) * DEGREE


def curb_index(rows):
    cells = defaultdict(list)
    for row in rows:
        g = row.get('shape', {})
        lines = [g['coordinates']] if g.get('type') == 'LineString' else g.get('coordinates', [])
        for line in lines:
            pts = [metric(x, y) for x, y, *_ in line]
            for (x, y), (u, v) in zip(pts, pts[1:]):
                dx, dy = u-x, v-y
                length = math.hypot(dx, dy)
                if length < .2:
                    continue
                segment = (x, y, dx, dy, length)
                for i in range(math.floor(min(x,u)/CELL), math.floor(max(x,u)/CELL)+1):
                    for j in range(math.floor(min(y,v)/CELL), math.floor(max(y,v)/CELL)+1):
                        cells[i,j].append(segment)
    return cells


def cross_section(px, py, tx, ty, cells):
    # Intersect a normal to the road with the closest parallel curb on each side.
    # Ignore cross streets, one-sided records, medians and large centerline offsets.
    left, right = 22., 22.
    for i in range(math.floor((px-22)/CELL), math.floor((px+22)/CELL)+1):
        for j in range(math.floor((py-22)/CELL), math.floor((py+22)/CELL)+1):
            for x, y, dx, dy, length in cells.get((i,j), ()):
                along = dx*tx + dy*ty
                if abs(along) < .94*length:
                    continue
                t = ((px-x)*tx+(py-y)*ty)/along
                if 0 <= t <= 1:
                    across = -(x+t*dx-px)*ty + (y+t*dy-py)*tx
                    if across > 0:
                        left = min(left, across)
                    else:
                        right = min(right, -across)
    width = left+right
    if max(left,right) < 22 and 4.5 <= width <= 36 and abs(left-right) <= max(2.5,.36*width):
        return width


def width_for_path(points, cells):
    samples = []
    tested = 0
    for (x, y), (u, v) in zip(points, points[1:]):
        dx, dy = u-x, v-y
        length = math.hypot(dx,dy)
        if length < 2:
            continue
        n = math.ceil(length/30)
        for i in range(n):
            t = (i+.5)/n
            width = cross_section(x+t*dx, y+t*dy, dx/length, dy/length, cells)
            if width is not None:
                samples.append((width,length/n))
        tested += length
    matched = sum(weight for _,weight in samples)
    if matched < max(8, tested*.52):
        return 0
    samples.sort()
    count = 0
    for width,weight in samples:
        count += weight
        if count >= .5*matched:
            if sum(w for value,w in samples if abs(value-width) <= max(1.6,.18*width)) >= .75*matched:
                return round(2*width)
            break
    return 0


def road_paths(blob, i, j, meta):
    data = iter(base64.b64decode(blob))
    def uint(first):
        val = first & 127
        shift = 7
        while first & 128:
            first = next(data)
            val |= (first & 127) << shift
            shift += 7
        return val
    def delta():
        n = uint(next(data))
        return (n >> 1) ^ -(n & 1)
    step = meta['tileSize']
    scale = meta['resolution']
    ox, oy = meta['origin']
    for first in data:
        n = uint(first)
        uint(next(data))  # road name ID
        x, y = i*step+uint(next(data)), j*step+uint(next(data))
        points = []
        for point in range(n):
            if point:
                x, y = x+delta(), y+delta()
            lat = math.degrees(math.atan(math.sinh(math.radians(oy+y/scale))))
            points.append(metric(ox+x/scale,lat))
        yield points


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, help='Archived SFMTA JSON export')
    parser.add_argument('--source-date', help='UTC date of source data update for an archived input')
    args = parser.parse_args()
    if args.input and not args.source_date:
        parser.error('--input requires --source-date')
    raw = args.input.read_bytes() if args.input else urlopen(SOURCE,timeout=60).read()
    date = args.source_date
    if not date:
        meta = json.load(urlopen('https://data.sfgov.org/api/views/pep9-66vw',timeout=30))
        date = datetime.fromtimestamp(meta['rowsUpdatedAt'],timezone.utc).date().isoformat()
    rows = json.loads(raw)
    if len(rows) >= 50000:
        raise ValueError('SFMTA export needs pagination')
    cells = curb_index(rows)
    with ZipFile(ROOT/'bay-airspace-data.zip') as z:
        packed = z.read('scenery/city-roads.json.gz')
    roads = json.loads(gzip.decompress(packed))
    meta = roads['meta']
    by_tile = {}
    widths = []
    for i,j,*kinds in roads['tiles']:
        ox,oy = meta['origin']
        step = meta['tileSize']/meta['resolution']
        lon = ox+(i+.5)*step
        lat = math.degrees(math.atan(math.sinh(math.radians(oy+(j+.5)*step))))
        if not -122.55 <= lon <= -122.34 or not 37.68 <= lat <= 37.85:
            continue
        for kind in (1,3,4):
            values = [width_for_path(path,cells) for path in road_paths(kinds[kind],i,j,meta)]
            if any(values):
                widths.extend(value/2 for value in values if value)
                by_tile[f'{i},{j},{kind}'] = base64.b64encode(bytes(values)).decode()
    if not widths:
        raise ValueError('No matched street widths')
    result = {'source':'San Francisco Municipal Transportation Agency, Blockfaces',
        'url':'https://data.sfgov.org/d/pep9-66vw','license':'ODC PDDL 1.0',
        'sourceUpdated':date,'sourceSHA256':sha256(raw).hexdigest(),'sourceRecords':len(rows),
        'centerlinesSHA256':sha256(packed).hexdigest(),'matchedRoadChunks':len(widths),
        'units':'half metres per byte; zero means no match',
        'method':'Length-weighted median of perpendicular distances between opposing mapped curb lines along the Census centerline. Limited to consistently matched street sections.',
        'tiles':by_tile}
    path = ROOT/'data/build/sf-road-widths.json'
    path.write_text(json.dumps(result,separators=(',',':'))+'\n')
    print(f'{len(widths)} road chunks, {len(rows)} blockfaces, median {median(widths):g} m, {path.stat().st_size:,} bytes')


if __name__ == '__main__':
    main()
