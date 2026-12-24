from workspace import cache_dir
from pathlib import Path
import json, math
from datetime import datetime
from zoneinfo import ZoneInfo
import h5py, numpy as np
from scipy.ndimage import map_coordinates
from PIL import Image
from pyproj import Transformer,CRS

W,S,E,N=-123.65,36.85,-121.15,38.95
base=cache_dir('archive')
source=base/'noaa'
output=base/'satellite'
output.mkdir(exist_ok=True)
merc=Transformer.from_crs(4326,3857,always_xy=True)
left,bottom=merc.transform(W,S)
right,top=merc.transform(E,N)
width=592
height=round(width*(top-bottom)/(right-left))
lons,lats=Transformer.from_crs(3857,4326,always_xy=True).transform(*np.meshgrid(np.linspace(left,right,width,endpoint=False)+(right-left)/width/2,np.linspace(top,bottom,height,endpoint=False)-(top-bottom)/height/2))
def val(a,k):
 return np.asarray(a[k]).item()
def sample(f,var,order=1):
 ds=f[var]
 p=f['goes_imager_projection'].attrs
 h=val(p,'perspective_point_height')
 proj=CRS.from_proj4(f"+proj=geos +sweep=x +lon_0={val(p,'longitude_of_projection_origin')} +h={h} +a={val(p,'semi_major_axis')} +b={val(p,'semi_minor_axis')} +units=m")
 x,y=Transformer.from_crs(4326,proj,always_xy=True).transform(lons,lats)
 dims=[]
 for c,coord in [('y',y/h),('x',x/h)]:
  axis=f[c]
  origin=val(axis.attrs,'add_offset')+int(axis[0])*val(axis.attrs,'scale_factor')
  step=(int(axis[1])-int(axis[0]))*val(axis.attrs,'scale_factor')
  dims.append((coord-origin)/step)
 y,x=dims
 j,i=math.floor(y.min())-1,math.floor(x.min())-1
 arr=ds[j:math.ceil(y.max())+2,i:math.ceil(x.max())+2].astype('float32')
 arr[arr==val(ds.attrs,'_FillValue')]=np.nan
 arr=arr*ds.attrs.get('scale_factor',1)+ds.attrs.get('add_offset',0)
 return map_coordinates(arr,[y-j,x-i],order=order,prefilter=False,mode='constant',cval=np.nan)
scenes=json.loads((source/'scenes.json').read_text())
frames=[]
for idx,scene in enumerate(scenes):
 link=scene['data']['ABI-L2-CMIPC']
 with h5py.File(source/Path(link).name,'r') as f:
  ref=sample(f,'CMI')
  dqf=sample(f,'DQF',0)
  start=f.attrs['time_coverage_start'].decode()
  end=f.attrs['time_coverage_end'].decode()
  valid=np.isfinite(ref)&(dqf==0)
  bright=np.uint8(255*np.clip((np.sqrt(np.maximum(np.nan_to_num(ref),0))-0.135)/0.275,0,1))
  assert valid.mean()>.99
  if valid.all():
   img=Image.fromarray(bright)
  else:
   img=Image.fromarray(bright).convert('LA');img.putalpha(Image.fromarray(np.uint8(valid)*255))
  name='visible-'+str(idx)+'.webp'
  img.save(output/name,quality=92,method=5)
  local=datetime.fromisoformat(end).astimezone(ZoneInfo('America/Los_Angeles'))
  frames.append(dict(offset=scene['offset'],image=name,scanStartUTC=start,scanEndUTC=end,endPST=local.strftime('%I:%M %p').lstrip('0')+' PST',url=link))
  print(idx,local,ref.min(),ref.max(),valid.mean(), flush=True)
data=dict(source='NOAA GOES-18 ABI Level 2 Cloud and Moisture Imagery, CONUS, channel 2 (0.64 µm visible red)',documentation='https://www.goes-r.gov/mission/ABI-bands-quick-info.html',archive='https://registry.opendata.aws/noaa-goes/',west=W,south=S,east=E,north=N,pixelGrid='EPSG:3857',width=width,height=height,processing='Bilinear reprojection of observed ABI L2 visible reflectance onto a Web Mercator grid. Fixed contrast stretch maps square-root reflectance 0.135 to 0.41 onto grayscale 0 to 255 for every frame. Good-quality pixels only. Cloud, land and ocean brightness are all visible; no cloud-height or precipitation classification.',frames=frames)
(output/'satellite.json').write_text(json.dumps(data,indent=2))
