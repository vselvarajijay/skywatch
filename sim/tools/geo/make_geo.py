from workspace import cache_dir
from pathlib import Path
import json, csv, io, collections, zipfile
from osgeo import ogr
from urban_shoreline import refine_land
ogr.UseExceptions()
folder=cache_dir('geo')
counties={'Alameda','Contra Costa','Marin','Napa','San Francisco','San Mateo','Santa Clara','Solano','Sonoma'}
box=[-124.2,36.3,-120.5,39.5]
w,s,e,n=box
clip=ogr.CreateGeometryFromWkt(f'POLYGON (({w} {s},{e} {s},{e} {n},{w} {n},{w} {s}))')
def read(name):
 return json.loads((folder/name).read_text())
def save(name,data):
 (folder/name).write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False)+'\n')
def p(coord):
 return [round(coord[0],5),round(coord[1],5)]
def geom_parts(geom,kind):
 if geom.GetGeometryName().upper()==kind: return [geom]
 return [part for i in range(geom.GetGeometryCount()) for part in geom_parts(geom.GetGeometryRef(i),kind)] if geom.GetGeometryName().upper() in ('MULTIPOLYGON','MULTILINESTRING','GEOMETRYCOLLECTION') else []
region=[]; land=[]; county_by_polygon=[]
for f in read('counties.json')['features']:
 name=f['properties']['NAME']
 g=ogr.CreateGeometryFromJson(json.dumps(f['geometry']))
 if name in counties:region.append((name,g))
 for poly in geom_parts(g.Intersection(clip),'POLYGON'):
  if poly.GetArea()<0.000006:continue
  rings=[[p(k) for k in poly.GetGeometryRef(i).GetPoints()] for i in range(poly.GetGeometryCount())]
  land.append(rings);county_by_polygon.append(name)
roads=[]
for f in read('roads.json')['features']:
 g=ogr.CreateGeometryFromJson(json.dumps(f['geometry']))
 for line in geom_parts(g.Intersection(clip),'LINESTRING'):
  coords=[p(x) for x in line.Simplify(0.0007).GetPoints()]
  if len(coords)>1: roads.append(coords)

z=zipfile.ZipFile(folder/'apt-csv.zip')
def faa(name):
 with z.open(name) as f:
  yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig'))
airports={}; runway_ids={}; records=[]
abbreviations={'Intl':'International','Muni':'Municipal','Fld':'Field','Exec':'Executive','Afb':'AFB'}
def title(text):
 return ' '.join(abbreviations.get(word,word) for word in text.title().split())
ownership={'MA':'U.S. Air Force','PU':'Public','PR':'Private'}
for row in faa('APT_BASE.csv'):
 if row['STATE_CODE']!='CA' or row['ARPT_STATUS']!='O' or row['SITE_TYPE_CODE'] not in ('A','C'):continue
 lat,lon=float(row['LAT_DECIMAL']),float(row['LONG_DECIMAL'])
 if not w<=lon<=e or not s<=lat<=n: continue
 pt=ogr.CreateGeometryFromWkt(f'POINT ({lon} {lat})')
 county=next((name for name,polygon in region if polygon.Intersects(pt)),None)
 if not county:continue
 aid=row['ARPT_ID']; a={ 'id':aid,'icao':row['ICAO_ID'] or None, 'name':title(row['ARPT_NAME']),'city':row['CITY'].title(),'county':county,'lat':round(lat,6),'lon':round(lon,6),
 'use':{'PU':'Public','PR':'Private'}[row['FACILITY_USE_CODE']],'ownership':ownership.get(row['OWNERSHIP_TYPE_CODE'],row['OWNERSHIP_TYPE_CODE']),
 'kind':{'A':'Airport','C':'Seaplane base'}[row['SITE_TYPE_CODE']],'runways':[]}
 airports[aid]=a
 records.append({'faa_id':aid,'icao_id':a['icao'],'name':a['name'],'faa_name':row['ARPT_NAME'],'kind':a['kind'],'facility_use':a['use'],'ownership':a['ownership'],
                 'associated_city':a['city'],'county':county,'latitude':a['lat'],'longitude':a['lon'],'elevation_ft_msl':row['ELEV'],'effective_date':row['EFF_DATE']})
ends=collections.defaultdict(dict)
for row in faa('APT_RWY_END.csv'):
 aid=row['ARPT_ID']
 if row['STATE_CODE']=='CA' and aid in airports and row['LAT_DECIMAL'] and row['LONG_DECIMAL']:
  ends[(aid,row['RWY_ID'])][row['RWY_END_ID']]=p([float(row['LONG_DECIMAL']),float(row['LAT_DECIMAL'])])
rwys=collections.defaultdict(list)
for row in faa('APT_RWY.csv'):
 if row['STATE_CODE']=='CA' and row['ARPT_ID'] in airports and row['RWY_ID']:
  aid=row['ARPT_ID'];rid=row['RWY_ID'];rwys[aid].append(rid)
  coords=list(ends[(aid,rid)].values())
  if len(coords)==2 and coords[0]!=coords[1]: airports[aid]['runways'].append(coords)
for row in records:
 row['published_runway_ids']=' | '.join(rwys[row['faa_id']])
 row['runways_with_end_coordinates']=len(airports[row['faa_id']]['runways'])
with (folder/'airports.csv').open('w',newline='') as f:
 writer=csv.DictWriter(f,fieldnames=records[0].keys());writer.writeheader();writer.writerows(sorted(records,key=lambda r:r['faa_id']))
labels=[]
for f in read('gnis.json')['features']:
 a=f['attributes'];name=a['gaz_name'];county=a['county_name']
 if (name,county) in [('Mountain View','Contra Costa'),('Fremont','Yolo')]:continue
 lon,lat=p(f['geometry']['points'][0])
 labels.append({'name':name,'lon':lon,'lat':lat})
data={'bbox':box,'airports':sorted(airports.values(),key=lambda a:a['id']),'land':land,'landCounties':county_by_polygon,'roads':roads,'cities':labels}
refine_land(data, folder/'tiger-water')
save('geo.json',data)
assert len(airports)==34 and len(labels)==34 and len(airports['SFO']['runways'])==4
print('JSON bytes', (folder/'geo.json').stat().st_size, 'airports',len(airports),'land polygons',len(land),'roads',len(roads),'cities',len(labels),'published strips',sum(map(len,rwys.values())),'geometries',sum(len(a['runways']) for a in airports.values()))
print(airports['SFO'])
