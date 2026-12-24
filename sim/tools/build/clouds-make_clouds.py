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
output=cache_dir('build') / 'clouds'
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
visible=json.loads((base/'satellite/satellite.json').read_text())
frames=[]
for idx, scene in enumerate(scenes):
    sources=scene['data']
    mask_url=sources['ABI-L2-ACMC']
    band_url=sources['ABI-L2-CMIPC']
    with h5py.File(source/Path(mask_url).name,'r') as cm, h5py.File(source/Path(band_url).name,'r') as band:
        category=sample(cm,'ACM',0)
        mask_quality=sample(cm,'DQF',0)
        reflectance=sample(band,'CMI')
        visible_quality=sample(band,'DQF',0)
        valid=(mask_quality==0)&(visible_quality==0)&np.isfinite(reflectance)&np.isfinite(category)
        is_cloud=valid&(category>=2)
        contrast=np.clip((np.sqrt(np.maximum(reflectance,0))-.135)/.275,0,1)
        alpha=np.where(is_cloud, np.where(category==3, 1, .52)*(.27+.73*contrast), 0)
        img=Image.new('RGBA',(width,height),(245,248,253,255))
        img.putalpha(Image.fromarray(np.around(255*alpha).astype('uint8')))
        name=f'cloud-{idx}.webp'
        img.save(output/name,lossless=True,method=5)
        with Image.open(output/name) as test:
            assert np.array_equal(np.asarray(test.getchannel('A')),np.asarray(img.getchannel('A')))
        fields=visible['frames'][idx]
        end=max(fields['scanEndUTC'],cm.attrs['time_coverage_end'].decode())
        frame=dict(offset=scene['offset'],image=name,scanStartUTC=fields['scanStartUTC'],scanEndUTC=end,endPST=fields['endPST'],maskURL=mask_url,visibleURL=band_url,goodCoveragePct=round(100*valid.mean(),2),cloudyAreaPct=round(100*is_cloud.mean(),2))
        frames.append(frame)
        print(idx,name,frame['goodCoveragePct'],frame['cloudyAreaPct'],(output/name).stat().st_size)
manifest=dict(source='NOAA GOES-18 ABI CONUS Clear Sky Mask and channel 2 visible imagery',archive='https://registry.opendata.aws/noaa-goes/',west=W,south=S,east=E,north=N,width=width,height=height,pixelGrid='EPSG:3857',processing='Paired scans share an acquisition start time. Cloud-mask category and both data-quality flags are sampled by nearest neighbor. Visible 0.64 micron reflectance is sampled bilinearly. Only good-quality pixels in both products and ACM categories 2 (probably cloudy) or 3 (cloudy) contribute. Whitish pixels have alpha from 0.27 to 1 according to the fixed visible stretch clamp((sqrt(reflectance)-0.135)/0.275, 0, 1), multiplied by 0.52 for probable clouds. Clear and missing pixels are transparent. Pixel grid is Web Mercator. Offsets mark half-hour samples; scanEndUTC is the later input scan end. Cloud heights and rainfall are not measured by this layer.',frames=frames)
(output/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
