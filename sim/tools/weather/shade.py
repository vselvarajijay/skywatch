from workspace import cache_dir
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import math,json,subprocess
from pathlib import Path
from PIL import Image,ImageFilter,ImageOps
import numpy as np

root=cache_dir('weather')
cache=root/'dem'
cache.mkdir(exist_ok=True)
# Crop to the requested geographic bounds in Web Mercator (edges may land between pixels).
west,south,east,north=-124.2,36.3,-120.5,39.5
z=10; world=256*2**z
def coords(lon,lat):
 return ((lon+180)/360*world,(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*world)
left,top=coords(west,north)
right,bottom=coords(east,south)
x0,y0=int(left//256),int(top//256)
x1,y1=int(right//256),int(bottom//256)
jobs=[(x,y) for y in range(y0,y1+1) for x in range(x0,x1+1)]
def get(job):
 x,y=job; target=cache/f'{z}-{x}-{y}.png'
 if not target.exists():
  subprocess.run(['curl','-fsS','--retry','3','--max-time','20',f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png','-o',str(target)],check=True)
 return x,y,np.array(Image.open(target).convert('RGB'),dtype=np.float32)
mosaic=np.zeros(((y1-y0+1)*256,(x1-x0+1)*256),dtype=np.float32)
with ThreadPoolExecutor(16) as pool:
 for x,y,rgb in pool.map(get,jobs):
  region=np.s_[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]
  mosaic[region]=np.maximum(rgb[:,:,0]*256+rgb[:,:,1]+rgb[:,:,2]/256.-32768,0)
# Blend finely resolved relief with broader shaded slopes. Gradients are measured per ground metre.
mpp=np.cos(np.radians(38))*2*math.pi*6378137/world
def shade(Z):
 dy,dx=np.gradient(Z,mpp)
 return np.tanh((dx+dy)*3.2)
a=shade(mosaic)
scale=8
dem=Image.fromarray(mosaic).resize((mosaic.shape[1]//scale,mosaic.shape[0]//scale),Image.Resampling.BILINEAR)
dy,dx=np.gradient(np.array(dem),mpp*scale)
b=Image.fromarray(np.tanh((dx+dy)*4.2)).resize((mosaic.shape[1],mosaic.shape[0]),Image.Resampling.BILINEAR)
val=np.clip(128+102*(a*0.72+np.array(b)*0.28),0,255)
val[mosaic<=0]=128
base=Image.fromarray(val.astype(np.uint8))
w,h=1600,round(1600*(bottom-top)/(right-left))
img=base.transform((w,h),Image.Transform.EXTENT,(left-x0*256,top-y0*256,right-x0*256,bottom-y0*256),Image.Resampling.BICUBIC)
for q in [60,51,45,38,30,25,20]:
 img.save(root/'terrain.webp','WEBP',quality=q,method=6)
 size=(root/'terrain.webp').stat().st_size
 if size<160000:break
print('tiles',len(jobs),'webp px',img.size,'q',q,'bytes',size)
print('bounds',west,south,east,north)
credits=json.loads('{}')
credits.update(source='Mapzen Terrain Tiles via AWS Open Data',url='https://registry.opendata.aws/terrain-tiles/',attribution='https://github.com/tilezen/joerd/blob/master/docs/attribution.md',crs='EPSG:3857',bbox=[west,south,east,north],width=w,height=h)
(root/'terrain-metadata.json').write_text(json.dumps(credits,indent=2))
img.thumbnail((600,600));img.save(root/'terrain-preview.jpg')
