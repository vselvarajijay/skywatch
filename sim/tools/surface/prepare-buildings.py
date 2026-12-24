from workspace import cache_dir
from pathlib import Path
from collections import Counter, defaultdict
import math, gzip, json, re
from shapely import make_valid
from shapely.geometry import Polygon, LineString, shape
from shapely.ops import polygonize, unary_union
from shapely.geometry.polygon import orient

root=cache_dir('surface')
fields=json.loads((cache_dir('geo') / 'geo.json').read_text())['airports']
layouts=json.loads(gzip.decompress((root/'layouts.json.gz').read_bytes()))['airports']
items=defaultdict(list)
def field_for(lon,lat):
    d, ident=min((math.hypot((f['lon']-lon)*math.cos(math.radians(lat)),f['lat']-lat)*111.2,f['id']) for f in fields)
    cutoff=5.2 if ident in ('SFO','OAK','SJC','SUU','NUQ') else 3 if ident in ('STS','APC','HWD','CCR','LVK') else 1.65
    return ident if d<=cutoff else None

def polygons(g):
    if g.is_empty: return
    if not g.is_valid: g=make_valid(g)
    if g.geom_type=='Polygon':
        if g.area > 9e-10: yield g
    elif g.geom_type in ('MultiPolygon','GeometryCollection'):
        for part in g.geoms: yield from polygons(part)

def osm_geometry(el):
    coords=lambda pts: [(p['lon'],p['lat']) for p in pts]
    if el['type']=='way':
        pts=coords(el.get('geometry',[]))
        return Polygon(pts) if len(pts)>3 and pts[0]==pts[-1] else Polygon()
    if el['type']!='relation': return Polygon()
    def group(role):
        lines=[LineString(coords(m['geometry'])) for m in el['members'] if m.get('role')==role and len(m.get('geometry',[]))>1]
        return unary_union(list(polygonize(lines))) if lines else Polygon()
    return group('outer').difference(group('inner'))

def meters(value):
    if value is None: return
    m=re.fullmatch(r'(\d+(?:\.\d+)?)\s*(ft|m|feet)?',str(value).strip().lower())
    if m:return float(m[1])*(.3048 if m[2] in ('ft','feet') else 1)

def dimensions(tags, kind):
    tagged=meters(tags.get('height'))
    if tagged and tagged<200: return tagged,'tag'
    levels=meters(tags.get('building:levels'))
    if levels and levels<60:return levels*3.5,'levels'
    return {'terminal':12,'hangar':9,'building':7}[kind],'typical'

def add(airport,geom,kind,tags,source):
    for poly in polygons(geom):
        h,src=dimensions(tags,kind)
        lo=meters(tags.get('min_height')) or 0
        items[airport].append(dict(poly=poly,kind=kind,height=h,base=min(lo,h-.2),method=src,source=source))

# Prefer the tagged terminal model where the FAA and OSM footprints overlap.
seen=set()
for filename in ['OSM-actual.json','osm-hangar-volumes.json']:
    if not (root/filename).exists():continue
    for el in json.loads((root/filename).read_bytes())['elements']:
        t=el.get('tags',{})
        cls=t.get('aeroway') if t.get('aeroway') in ('terminal','hangar') else t.get('building')
        if cls not in ('terminal','hangar') or t.get('disused')=='yes' or t.get('abandoned')=='yes':continue
        key=(el['type'],el.get('id'))
        if key in seen:continue
        seen.add(key)
        g=osm_geometry(el)
        if g.is_empty:continue
        p=g.centroid;airport=field_for(p.x,p.y)
        if airport:add(airport,g,cls,t,'OSM')

for airport,l in layouts.items():
    if l['source']!='FAA':continue
    osm=unary_union([item['poly'] for item in items[airport]]) if items[airport] else Polygon()
    for f in l['features']:
        if f['kind'] not in ('building','terminal') or f.get('status')=='closed':continue
        g=shape(f['geometry'])
        if not g.is_valid:g=make_valid(g)
        remainder=g.difference(osm)
        if remainder.area < g.area*.10: continue
        cls='hangar' if 'hangar' in f['name'].lower() else f['kind']
        add(airport,remainder,cls,{},'FAA')

out={}
for airport,group in items.items():
    entries=[]
    for b in group:
        poly=b.pop('poly').simplify(.000006,preserve_topology=True)
        if poly.is_empty or poly.geom_type!='Polygon':continue
        poly=orient(poly,sign=1)
        rings=[[[round(lon,6),round(lat,6)] for lon,lat in ring.coords[:-1]] for ring in [poly.exterior,*poly.interiors]]
        xmin,ymin,xmax,ymax=poly.bounds
        entries.append({**b,'cx':round((xmin+xmax)/2,6),'cy':round((ymin+ymax)/2,6),'radius':round(math.hypot(xmax-xmin,(ymax-ymin)/math.cos(math.radians(ymin)))/2,7),'rings':rings})
    if entries:out[airport]=entries
data={'airports':out,'units':'metres above the local runway plane','attribution':'FAA Aeronautical Information Services airport diagram building footprints; © OpenStreetMap contributors, ODbL 1.0 (2026-12-13 snapshot).','heightMethod':'OSM height where tagged, otherwise 3.5 m per tagged level. Untagged terminals use 12 m, hangars 9 m and other airport buildings 7 m. Minimum height tags are respected. Where FAA and OSM overlap, OSM takes priority.'}
raw=json.dumps(data,separators=(',',':')).encode()
(root/'buildings.json.gz').write_bytes(gzip.compress(raw,mtime=0))
allrows=sum(out.values(),[])
print(len(allrows),'footprints',len(out),'fields',Counter(z['method'] for z in allrows),Counter(z['kind'] for z in allrows),{k:len(v) for k,v in sorted(out.items())},'bytes',(root/'buildings.json.gz').stat().st_size)
