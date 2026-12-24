from workspace import cache_dir
import urllib.parse,subprocess,json
names=['San Francisco','Oakland','San Jose','Santa Rosa','Napa','Petaluma','San Rafael','Berkeley','Palo Alto','Fremont','Livermore','Concord','Fairfield','Half Moon Bay','San Mateo','San Carlos','Vallejo','Vacaville','Santa Clara','Hayward','Novato','Mountain View','Walnut Creek','Sonoma','Morgan Hill','Gilroy','Sacramento','Stockton','Santa Cruz','San Martin','Cloverdale','Antioch','San Ramon','Healdsburg']
q={'f':'json','geometry':'-124.2,36.3,-120.5,39.5','geometryType':'esriGeometryEnvelope','inSR':4326,'outSR':4326,'outFields':'gaz_name,county_name','where':"state_alpha='CA' AND gaz_name IN ("+','.join("'"+n+"'" for n in names)+')','returnGeometry':'true'}
base='https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/3/query'
result=json.loads(subprocess.check_output(['curl','-fsSL','--max-time','30','--retry','2',base+'?'+urllib.parse.urlencode(q)]))
if 'error' in result: raise RuntimeError(result)
print(len(result["features"]),result["features"][:2])
open('gnis.json','w').write(json.dumps(result))
