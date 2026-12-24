from workspace import cache_dir
from pathlib import Path
import urllib.request, urllib.parse, datetime, csv, concurrent.futures, json
D=cache_dir('surface')
a=list(csv.DictReader(open(cache_dir('geo') / 'airports.csv')))
def fetch(s):
 u='https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/AM_'+s+'/FeatureServer/0/query'
 params=dict(where="FAA_ID IN ('SFO','SJC','STS')", outFields='*',returnGeometry='true',outSR=4326,geometryPrecision=6,f='json')
 url=u+'?'+urllib.parse.urlencode(params)
 js=json.load(urllib.request.urlopen(url))
 assert 'error' not in js and not js.get('exceededTransferLimit')
 (D/('FAA-'+s+'.json')).write_text(json.dumps(js,separators=(',',':')))
 print(s,len(js['features']),flush=True)
def osm():
 bbox='36.85,-123.65,38.95,-121.15'
 q=f'[out:json][timeout:100][date:"2026-12-13T23:00:00Z"];(way["aeroway"~"^(runway|taxiway|taxilane|apron|terminal)$"]({bbox});relation["aeroway"~"^(runway|taxiway|apron|terminal)$"]({bbox}););out geom;'
 (D/'geometry-overpass.ql').write_text(q)
 for base in ['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass.private.coffee/api/interpreter']:
  try:
   u=base+'?'+urllib.parse.urlencode({'data':q}); req=urllib.request.Request(u,headers={'User-Agent':'BayAirspaceReplay/1.0 (regional airport cartography)'}); js=json.load(urllib.request.urlopen(req,timeout=125))
   if 'remark' in js: raise RuntimeError(js['remark'])
   js['geometryDate']='2026-12-13T23:00:00Z'
   js['source']=base
   (D/'OSM-actual.json').write_text(json.dumps(js,separators=(',',':')))
   print('OSM',len(js['elements']),base,flush=True);return
  except Exception as ex: print(base,ex,flush=True)
 raise RuntimeError('No dated Overpass response for the airfield geometry')
with concurrent.futures.ThreadPoolExecutor(5) as ex:
 jobs=[ex.submit(fetch,s) for s in ['Apron','Building','Taxiway','Runway']]+[ex.submit(osm)]
 for j in jobs: j.result()
