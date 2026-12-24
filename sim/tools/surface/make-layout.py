from workspace import cache_dir
from pathlib import Path
import gzip,json,math,collections,csv,sys
from shapely.geometry import Polygon,LineString,MultiPolygon,shape,mapping
from shapely.ops import polygonize,unary_union
from shapely import make_valid
D=cache_dir('surface')
airports={x['id']:x for x in json.load(open(cache_dir('geo') / 'geo.json'))['airports']}
layout={id:{'source':'none','features':[],'bbox':None} for id in airports}
degrees=math.pi/180
def nearest(x,y):
 d,id=min((math.hypot((a['lon']-x)*math.cos(y*degrees),(a['lat']-y))*111.2,id) for id,a in airports.items())
 lim=5.2 if id in ('SFO','OAK','SJC','SUU','NUQ') else 3 if id in ('STS','APC','HWD','CCR','LVK') else 1.65
 if d>lim:return None
 return id
def polygons(rings):
 polys=[Polygon(r) for r in rings if len(r)>=4]
 if not polys:return None
 # Pair outer and inner rings by containment via odd-even parity.
 geom=polys[0]
 for poly in polys[1:]:geom=geom.symmetric_difference(poly)
 return geom
def add(id,source,kind,name,geom,status=''):
 if geom is None or geom.is_empty:return
 if not geom.is_valid: geom=make_valid(geom)
 if geom.geom_type in ('GeometryCollection','MultiLineString'):
  for g in geom.geoms: add(id,source,kind,name,g,status)
  return
 if geom.geom_type not in ('Polygon','MultiPolygon','LineString'):return
 l=layout[id]
 l['source']=source
 geom=geom.simplify(.000003,preserve_topology=True)
 feat=dict(kind=kind,name=name or '',geometry=mapping(geom))
 if status:feat['status']=status
 l['features'].append(feat)
for service in ('Runway','Taxiway','Apron','Building'):
 d=json.load(open(D/f'FAA-{service}.json'))
 for e in d['features']:
  a=e['attributes']; name=a.get('RWY_ID') or a['DESIGNATOR'] or ''
  if name=='UNK':name=''
  if service in ('Building','Apron'):name=name.title().replace('Intl Terminal','International Terminal')
  kind='terminal' if service=='Building' and 'Terminal' in name else service.lower()
  status=next((v for k,v in a.items() if k.endswith('_OPER')),None)
  add(a['FAA_ID'],'FAA',kind,name,polygons(e['geometry']['rings']),'closed' if status=='7' else '')
osm_path=D/'OSM-actual.json'
osm=json.load(open(osm_path))
def geom_of(e,kind):
 coords=lambda points:[(round(p['lon'],6),round(p['lat'],6)) for p in points]
 if e['type']=='way':
  c=coords(e['geometry'])
  if len(c)<2:return None
  if c[0]==c[-1] and len(c)>3 and (kind in ('terminal','apron') or e['tags'].get('area')=='yes'):return Polygon(c)
  return LineString(c)
 members=e['members']; output=[]
 for role in ['outer','inner']:
  lines=[LineString(coords(m['geometry'])) for m in members if m['role']==role and len(m.get('geometry',[]))>=2]
  result=list(polygonize(lines)) if lines else []
  output.append(unary_union(result))
 return output[0].difference(output[1])
for e in osm['elements']:
 t=e['tags']
 if t.get('abandoned')=='yes' or t.get('disused')=='yes':continue
 kind=t['aeroway']
 if kind=='taxilane':kind='taxiway'
 g=geom_of(e,kind)
 if g is None or g.is_empty: continue
 id=nearest(g.centroid.x,g.centroid.y)
 if not id or id in ('SFO','SJC','STS'):continue
 if id=='4CA2' and g.distance(shape({'type':'Point','coordinates':[airports[id]['lon'],airports[id]['lat']]}))>.003:continue
 nm=t.get('ref') or t.get('name') or ''
 if kind=='terminal':nm=t.get('name') or t.get('ref') or ''
 add(id,'OSM',kind,nm,g)
# For fields without geometry keep an explicit list even where no surveyed endpoints exist.
geo=json.load(open(cache_dir('geo') / 'geo.json'))
for a in geo['airports']:
 l=layout[a['id']]
 if not l['features']:
  for r in a['runways']:add(a['id'],'FAA NASR','runway','',LineString(r))
 label_area={}
 for i,f in enumerate(l['features']):
  g=shape(f['geometry'])
  name=f['name']; k=(f['kind'],name); score=g.length if g.geom_type=='LineString' else g.area
  if name and (k not in label_area or label_area[k][0]<score):label_area[k]=(score,i)
 for _,i in label_area.values():
  f=l['features'][i];g=shape(f['geometry'])
  p=g.interpolate(.5,normalized=True) if g.geom_type=='LineString' else g.representative_point()
  f['label']=[round(p.x,6),round(p.y,6)]
 if l['features']:
  boxes=[shape(f['geometry']).bounds for f in l['features']]
  l['bbox']=[min(b[0] for b in boxes),min(b[1] for b in boxes),max(b[2] for b in boxes),max(b[3] for b in boxes)]
prefix='https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/AM_'
meta={'FAA':{'name':'FAA Aeronautical Information Services airport diagrams','edited':'2026-10-29','layers':{s:prefix+s+'/FeatureServer/0' for s in ['Runway','Taxiway','Apron','Building']},'coverage':['SFO','SJC','STS'],'attribution':'FAA Aeronautical Information Services'},'OSM':{'name':'OpenStreetMap contributors','snapshot':osm['geometryDate'],'serverSnapshot':osm['osm3s']['timestamp_osm_base'],'archive':osm['source'],'query':(D/'geometry-overpass.ql').read_text(),'copyright':'https://www.openstreetmap.org/copyright','license':'Open Database License (ODbL) 1.0','note':'Airport movement surfaces and terminals assigned to the closest FAA airport reference point within a size-dependent proximity cutoff. An empty features array indicates no mapped geometry in this extract.'},'FAA NASR':{'name':'FAA airport record runway survey endpoints','effective':'2026-11-26','url':'https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/2026-11-26/'}}
final={'sources':meta,'airports':layout}
raw=json.dumps(final,separators=(',',':')).encode()
p=D/'layouts.json.gz'; tmp=p.with_suffix('.tmp');tmp.write_bytes(gzip.compress(raw,mtime=0));tmp.rename(p)
(D/'layout-sources.json').write_text(json.dumps(meta,indent=2))
for id,l in layout.items():print(id,l['source'],len(l['features']),dict(collections.Counter(f['kind'] for f in l['features'])))
print('bytes',p.stat().st_size,'snapshot',meta['OSM']['snapshot'])
