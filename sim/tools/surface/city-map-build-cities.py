"""Prepare progressive offline Overture city footprints from a dated z14 PMTiles extract."""
from workspace import cache_dir
from pathlib import Path
import base64, collections, concurrent.futures, gzip, json, math, os, shutil, struct
from pmtiles.reader import MmapSource,all_tiles
from mapbox_vector_tile.Mapbox import vector_tile_pb2
from shapely.geometry import Point,Polygon
from shapely.strtree import STRtree
from functools import partial
from multiprocessing import get_context
D=cache_dir('surface'); OUT=D/'city-buildings'
OUT.mkdir(exist_ok=True)
Z=2**14; EX=4096; SCALE=360/(Z*EX)
def var(n):
 b=bytearray()
 while n>127:b.append(128+(n&127));n>>=7
 b.append(n);return b
def lonlat(x,y):
 return x*SCALE-180,math.degrees(math.atan(math.sinh(math.pi*(1-2*y/(EX*Z)))))
# Suppress co-located, airport-specific models supplied by the higher-detail airport layer.
airfields=json.load(gzip.open(D/'buildings.json.gz'))['airports']
airshapes=[Polygon(e['rings'][0],e['rings'][1:]).buffer(.000015) for row in airfields.values() for e in row]
airshapes.extend(Polygon(e['rings'][0],e['rings'][1:]).buffer(.000015) for e in json.load(open(D/'sfo-landside.json'))['garages'])
trees=collections.defaultdict(list)
for p in airshapes:
 if p.is_empty:continue
 minx,miny,maxx,maxy=p.bounds
 for ix in range(math.floor(minx*10),math.floor(maxx*10)+1):
  for iy in range(math.floor(miny*10),math.floor(maxy*10)+1):trees[ix,iy].append(p)
trees={k:STRtree(v) for k,v in trees.items()}
def forbidden(lon,lat):
 t=trees.get((math.floor(lon*10),math.floor(lat*10)))
 return t is not None and len(t.query(Point(lon,lat),predicate='within'))>0
def shape(geom):
 i=x=y=0;rings=[];ring=None
 while i<len(geom):
  cmd=geom[i]&7;count=geom[i]>>3;i+=1
  if cmd==7:continue
  if cmd not in (1,2):raise ValueError(cmd)
  for _ in range(count):
   a,b=geom[i:i+2];i+=2;x+=(a>>1)^-(a&1);y+=(b>>1)^-(b&1)
   if cmd==1:ring=[];rings.append(ring)
   ring.append((x,y))
 return [r for r in rings if len(r)>2]
def packfeature(rings,h,style,roofh):
 data=bytearray(var(round(h*2)));data+=var(style);data+=var(round(roofh*2));data+=var(len(rings));px=py=0
 for r in rings:
  data+=var(len(r))
  for x,y in r:
   dx=x-px;dy=y-py;data+=var((dx<<1)^(dx>>31));data+=var((dy<<1)^(dy>>31));px=x;py=y
 return data
def f_tile(item):
 (z,tx,ty),compressed=item;tile=vector_tile_pb2.tile.FromString(gzip.decompress(compressed));feats=[];counts=collections.Counter()
 layer=next((l for l in tile.layers if l.name=='building'),None)
 if layer is None:return tx,ty,[],{},b''
 wanted={'height','num_floors','is_underground','class','subtype','facade_material','roof_color','facade_color','roof_shape','roof_height','@name'}
 keys=layer.keys;vals=[v.ListFields()[0][1] for v in layer.values]
 for f in layer.features:
  prop={keys[a]:vals[b] for a,b in zip(f.tags[::2],f.tags[1::2]) if keys[a] in wanted}
  if prop.get('is_underground') or f.type!=3:continue
  rings=shape(f.geometry)
  if not rings:continue
  pts=rings[0];xs,ys=zip(*pts);mx=(min(xs)+max(xs))/2;my=(min(ys)+max(ys))/2
  if mx<0 or my<0 or mx>=EX or my>=EX:continue
  lon,lat=lonlat(tx*EX+mx,ty*EX+my)
  if forbidden(lon,lat):continue
  featureclass=prop.get('class',prop.get('subtype',''))
  h=prop.get('height');kind='height'
  if h is None or h<=0:
   floors=prop.get('num_floors');h=floors*3.1 if floors and floors>0 else 9 if featureclass in ('commercial','industrial','warehouse','office','retail') else 6
   kind='floors' if floors and floors>0 else 'assumed'
  if h>440:continue
  style=1 if prop.get('facade_material')=='glass' else 0
  material=str(prop.get('facade_material','')).lower()
  if material in ('brick','bricks','stone','sandstone'):style|=8
  if material in ('metal','steel','aluminium','aluminum'):style|=16
  if material in ('concrete','plaster','stone'):style|=32
  color=str(prop.get('roof_color','')).lstrip('#')
  if len(color)==6:
   try:
    lum=sum(w*int(color[j:j+2],16) for j,w in [(0,.2126),(2,.7152),(4,.0722)])
    style|=(1+int(lum//32))<<6
   except ValueError:pass
  roofh=prop.get('roof_height',0)
  if prop.get('roof_shape')=='pyramidal' and roofh and roofh>1:style|=2
  elif prop.get('@name')=='Transamerica Pyramid':
   # Designed 175-foot aluminum spire above the tapering facade; simple massing here.
   style|=2;roofh=h*.85
  elif prop.get('@name')=='Salesforce Tower':
   style|=4;roofh=h*.17
  else:roofh=0
  area=abs(sum(x1*y2-x2*y1 for (x1,y1),(x2,y2) in zip(pts,pts[1:]+pts[:1])))*.5
  if area<4:continue
  score=area + h*h*4
  encoded=packfeature(rings,h,style,min(h,roofh))
  counts[kind]+=1;feats.append((score,h,encoded))
 feats.sort(key=lambda a:-a[0])
 pack=lambda ff:bytes(struct.pack('<HHI',tx,ty,len(ff))+b''.join(k for _,_,k in ff))
 top=[f for i,f in enumerate(feats) if (i<5 and f[0]>=4500) or f[1]>=53 or f[0]>65000]
 return tx,ty,top and pack(top),dict(counts),pack(feats) if feats else b''
def b64gz(b):return base64.b64encode(gzip.compress(b,compresslevel=6,mtime=0)).decode()
if __name__=='__main__':
 counters=collections.Counter();chunks=collections.defaultdict(list);overview=[];overviewcount=0
 with open(D/'city-map/bay.pmtiles','rb') as f, concurrent.futures.ProcessPoolExecutor(max_workers=6,mp_context=get_context('fork')) as pool:
  for ix,(x,y,top,cc,packed) in enumerate(pool.map(f_tile,all_tiles(MmapSource(f)),chunksize=12)):
   counters.update(cc)
   if packed:chunks[(x//2,y//2)].append(packed)
   if top:overview.append(top);overviewcount+=struct.unpack_from('<I',top,4)[0]
   if ix%1000==0:print(ix,dict(counters),flush=True)
 index=[];nbytes=0
 for (x,y),group in chunks.items():
  key=f'{x}-{y}';s=f'window.bayCityTileData("{key}","{b64gz(b"".join(group))}");\n'
  path=OUT/(key+'.js');path.write_text(s)
  index.append(key);nbytes+=len(s)
 meta={'name':'Overture Maps buildings','release':'2026-11-18.0','source':'https://docs.overturemaps.org/examples/overture-tiles/','attribution':'© Overture Maps Foundation and © OpenStreetMap contributors. ODbL 1.0. Additional suppliers are credited in the Overture buildings attribution.','attributionUrl':'https://docs.overturemaps.org/attribution/','bounds':[-123.55,36.91,-121.19,38.89],'footprints':sum(counters.values()),'heights':dict(counters),'overviewCount':overviewcount,'detailLevel':13,'tiles':sorted(index),'overview':b64gz(b''.join(overview))}
 (D/'city-buildings.json').write_text(json.dumps(meta,separators=(',',':')))
 print('Complete',len(index),dict(counters),nbytes,overviewcount,flush=True)
