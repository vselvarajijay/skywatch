"""Generate a north-up, uniformly spaced Web Mercator grid from the original Terrarium tiles."""
from workspace import cache_dir
from pathlib import Path
import base64, gzip, json, math
import numpy as np
from PIL import Image

out = cache_dir('surface')
cache = cache_dir('weather') / 'dem'
west, south, east, north = -124.2, 36.3, -120.5, 39.5
world = 256 * 2**10
merc = lambda lat: math.degrees(math.asinh(math.tan(math.radians(lat))))
pixel = lambda lon,lat: ((lon+180)*world/360, (180-merc(lat))*world/360)
left,top = pixel(west,north)
right,bottom = pixel(east,south)
x0,x1 = int(left//256),int(right//256)
y0,y1 = int(top//256),int(bottom//256)
canvas = np.zeros(((y1-y0+1)*256,(x1-x0+1)*256),dtype='float32')
for y in range(y0,y1+1):
    for x in range(x0,x1+1):
        rgb = np.array(Image.open(cache / f'10-{x}-{y}.png').convert('RGB'),dtype='float32')
        canvas[256*(y-y0):256*(y-y0+1),256*(x-x0):256*(x-x0+1)] = np.maximum(0, rgb[:,:,0]*256+rgb[:,:,1]+rgb[:,:,2]/256-32768)
width = 1001
height = 1 + round((width-1)*(bottom-top)/(right-left))
dx,dy = (right-left)/(width-1),(bottom-top)/(height-1)
grid = Image.fromarray(canvas).resize((width,height),Image.Resampling.BILINEAR,box=(left-x0*256-dx*.5,top-y0*256-dy*.5,right-x0*256+dx*.5,bottom-y0*256+dy*.5))
grid = np.rint(np.asarray(grid)).astype('<i2')
# Retain integer metres; delta coding reduces the gzipped size.
delta = grid.copy()
delta[:,1:] -= grid[:,:-1]
meta = dict(width=width,height=height,west=west,east=east,northMerc=merc(north),southMerc=merc(south),
    elevations=base64.b64encode(delta.tobytes()).decode(),source='Mapzen Terrain Tiles, Terrarium z10',units='metres',encoding='int16le-row-delta-base64')
raw = json.dumps(meta,separators=(',',':')).encode()
(out / 'relief.json.gz').write_bytes(gzip.compress(raw,compresslevel=9,mtime=0))
print(width,height, int(grid.max()), (out/'relief.json.gz').stat().st_size)
for name,lon,lat in [('Diablo',-121.914,37.881),('Tamalpais',-122.597,37.924),('San Bruno',-122.437,37.687)]:
    xx=round((lon-west)/(east-west)*(width-1)); yy=round((merc(north)-merc(lat))/(merc(north)-merc(south))*(height-1))
    print(name,'sampled elevation (m)',grid[yy,xx])
