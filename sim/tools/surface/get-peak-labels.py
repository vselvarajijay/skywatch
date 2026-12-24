from workspace import cache_dir
import json,subprocess,urllib.parse
from pathlib import Path
names=['Mount Diablo','San Bruno Mountain','Montara Mountain','Mount Tamalpais','Mount Hamilton','Mission Peak','San Pedro Mountain','Black Mountain','Mount Umunhum','Sonoma Mountain','Mount Saint Helena','Twin Peaks']
bbox='-123.0,37.0,-121.5,38.75'
params={'f':'json','geometry':bbox,'geometryType':'esriGeometryEnvelope','inSR':4326,'outSR':4326,'outFields':'gaz_name,county_name,feature_id','where':"state_alpha = 'CA' AND gaz_name IN ("+','.join("'"+n+"'" for n in names)+')','returnGeometry':'true'}
url='https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/5/query?'+urllib.parse.urlencode(params)
raw=json.loads(subprocess.check_output(['curl','-fsSL','--retry','1','--max-time','15',url]))
if 'error' in raw:
 params['outFields']='gaz_name,county_name';url=url[:url.index('?')+1]+urllib.parse.urlencode(params)
 raw=json.loads(subprocess.check_output(['curl','-fsSL','--retry','1','--max-time','15',url]))
peaks=[]
for f in raw['features']:
 a=f['attributes'];g=f['geometry']
 if a['gaz_name']=='Twin Peaks' and a['county_name']!='San Francisco':continue
 x,y=(g['points'][0] if 'points' in g else (g['x'],g['y']))
 if a['gaz_name']=='Black Mountain' and a['county_name']!='Santa Clara': continue
 peaks.append({'name':a['gaz_name'],'lon':round(x,6),'lat':round(y,6),'county':a['county_name']})
peaks.sort(key=lambda p:names.index(p['name']))
(cache_dir('surface') / 'peaks.json').write_text(json.dumps(peaks,separators=(',',':')))
print(peaks)
