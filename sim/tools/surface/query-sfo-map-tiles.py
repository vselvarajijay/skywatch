from workspace import cache_dir
import urllib.request,urllib.error,concurrent.futures, itertools,json,xml.etree.ElementTree as ET
from pathlib import Path
d=cache_dir('surface')
def f(key_bounds):
 k,box=key_bounds
 url='https://api.openstreetmap.org/api/0.6/map?bbox='+','.join(str(round(n,5)) for n in box)
 try:
  p=d/f'sfo-tile-{k}.osm'
  if not p.exists():
   req=urllib.request.Request(url,headers={'User-Agent':'BayAirspaceReplay/1.0 (airport scenery)'})
   with urllib.request.urlopen(req,timeout=24) as res: p.write_bytes(res.read())
  doc=ET.parse(p)
  found=[]
  for el in doc.getroot():
   t={x.get('k'):x.get('v') for x in el.findall('tag')}
   if t.get('tower:type') in ['communication','communications','radio'] or t.get('man_made') in ('communications_tower','mast','tower','antenna','control_tower') or 'communication:radio' in t or t.get('iata')=='SFO':
    found.append([el.tag,el.get('id'),el.get('timestamp'),t.get('man_made'),t.get('tower:type'),t.get('aeroway'),t.get('height')])
  print(k,found,flush=True)
 except urllib.error.HTTPError as e:print(k,e.code,e.read(160),flush=True)
 except Exception as e:print(k,str(e),flush=True)
ys=[37.597,37.613,37.629,37.645];xs=[-122.409,-122.388,-122.367,-122.346];jobs=[(str(i)+str(j),(xs[i],ys[j],xs[i+1],ys[j+1])) for i in range(3) for j in range(3)]
with concurrent.futures.ThreadPoolExecutor(3) as p:list(p.map(f,jobs))
