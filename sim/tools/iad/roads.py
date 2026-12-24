"""Encode centerlines for the existing Mercator road renderer."""
import base64
from collections import defaultdict
import math
from terrain import merc


def varint(value):
    chunks = bytearray()
    while value >= 128:
        chunks.append((value & 127) | 128)
        value >>= 7
    chunks.append(value)
    return chunks


def road_tiles(roads):
    origin = [-79, 40]
    resolution, tile_size = 100000, 3072
    groups = defaultdict(lambda: defaultdict(bytearray))
    names = {'': 0}
    seen = set()

    def pack(points, tile, kind, name_id):
        if len(points) < 2:
            return
        buf = groups[tile][kind]
        x, y = points[0]
        for token in [len(points), name_id, x % tile_size, y % tile_size]:
            buf.extend(varint(token))
        for nx, ny in points[1:]:
            for delta in (nx-x, ny-y):
                buf.extend(varint(delta*2 if delta>=0 else -2*delta-1))
            x, y = nx, ny

    for kind, name, path in roads:
        coords = [(round((lon-origin[0])*resolution), round((merc(lat)-origin[1])*resolution)) for lon,lat in path]
        key = tuple(coords if coords[0] <= coords[-1] else reversed(coords)), kind
        if key in seen:
            continue
        seen.add(key)
        name_id = names.setdefault(name, len(names))
        chunk = [coords[0]]
        tile = tuple(v//tile_size for v in coords[0])
        for start, end in zip(coords, coords[1:]):
            dx, dy = end[0]-start[0], end[1]-start[1]
            count = max(1, math.ceil(max(abs(dx),abs(dy))/500))
            for n in range(1,count+1):
                point = (start[0]+round(dx*n/count), start[1]+round(dy*n/count))
                if point == chunk[-1]:
                    continue
                chunk.append(point)
                target = tuple(v//tile_size for v in point)
                if target != tile:
                    pack(chunk, tile, kind, name_id)
                    tile, chunk = target, [point]
        pack(chunk, tile, kind, name_id)
    tiles = [[*tile, *(base64.b64encode(classes[k]).decode() for k in range(5))] for tile,classes in sorted(groups.items())]
    return dict(meta=dict(origin=origin, tileSize=tile_size, resolution=resolution), names=list(names), tiles=tiles)
