from workspace import cache_dir
from pathlib import Path
import json, urllib.parse, urllib.request, concurrent.futures
d=cache_dir('surface')
airports=json.load(open(cache_dir('geo') / 'geo.json'))['airports']
q='[out:json][timeout:70][date:"2026-12-13T23:00:00Z"];(nwr["building"="hangar"](36.85,-123.65,38.95,-121.15);nwr["aeroway"="hangar"](36.85,-123.65,38.95,-121.15););out geom;'
def get(kind,url,params):
 try:
  request=urllib.request.Request(url+'?'+urllib.parse.urlencode(params),headers={'User-Agent':'BayAirspaceReplay/1.0 (airport cartography)'})
  r=json.load(urllib.request.urlopen(request,timeout=65)); assert not r.get('remark') and not r.get('error') and not r.get('exceededTransferLimit'),str(r)[:200]
  (d/(kind+'-volumes.json')).write_text(json.dumps(r,separators=(',',':')))
  print(kind,len(r.get('elements',r.get('features',[]))),flush=True)
 except Exception as ex: print(kind,type(ex).__name__,str(ex)[:200],flush=True)
with concurrent.futures.ThreadPoolExecutor(2) as ex:
 jobs=[ex.submit(get,'osm-hangar','https://overpass-api.de/api/interpreter',{'data':q}),ex.submit(get,'faa-all','https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/AM_Building/FeatureServer/0/query',dict(where="FAA_ID IN ("+','.join("'"+a['id']+"'" for a in airports)+")",outFields='*',returnGeometry='true',outSR=4326,geometryPrecision=6,f='json'))]
 for j in jobs: j.result()
