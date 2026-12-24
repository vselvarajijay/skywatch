"""Pack Natural Earth map paths into local five-degree Mercator tiles."""
from workspace import cache_dir
from pathlib import Path
import json,csv,math,collections
from shapely.geometry import shape,box
from shapely import clip_by_rect
import shapefile
base=cache_dir('geography')
dest=cache_dir('surface') / 'follow-geography.json'
tiles={}
size=5
def cell(x,y):
    return tiles.setdefault(f'{x},{y}',{})
def merc(lat):
    return math.degrees(math.asinh(math.tan(math.radians(max(-85,min(85,lat))))))
def rings(g):
    if g.is_empty:return
    if g.geom_type=='Polygon':
        yield g.exterior.coords
        for h in g.interiors:yield h.coords
    elif g.geom_type=='LineString':yield g.coords
    elif g.geom_type.startswith('Multi') or g.geom_type=='GeometryCollection':
        for part in g.geoms:yield from rings(part)
def add(g,kind,tolerance):
    if g.is_empty:return
    if g.geom_type.startswith('Multi'):
        for part in g.geoms:add(part,kind,tolerance)
        return
    g=g.simplify(tolerance,preserve_topology=False)
    if g.is_empty:return
    l,b,r,t=g.bounds
    if r-l<.012 and t-b<.012:return
    for x in range(math.floor(l/size)*size, min(175,math.floor(r/size)*size)+1,size):
        for y in range(max(-85,math.floor(b/size)*size),min(80,math.floor(t/size)*size)+1,size):
            sub=clip_by_rect(g,x,y,x+size,y+size)
            offset=merc(y)
            for ring in rings(sub):
                path=[]
                for lon,lat,*_ in ring:
                    a=round((lon-x)*1000);v=round((merc(lat)-offset)*1000)
                    if len(path)<2 or path[-2:]!=[a,v]:path.extend((a,v))
                if len(path)>=(6 if kind in ('land','lake') else 4):
                    cell(x,y).setdefault(kind,[]).append(path)
def read(name):
    return json.load((base/(name+'.json')).open())['features']
# Use the finer coastline around the majority of these flight paths.
coast_bounds=(-169,14,-62,67)
coast_box=box(*coast_bounds)
for feature in read('50m_land'):
    g=shape(feature['geometry'])
    add(g.difference(coast_box) if coast_box.intersects(g) else g,'land',.029)
for feature in read('10m_land'):
    add(clip_by_rect(shape(feature['geometry']),*coast_bounds),'land',.003)
for name,kind,tolerance in [
 ('50m_lakes','lake',.022),('50m_rivers','river',.025),
 ('50m_admin_1_states_provinces_lines','boundary',.027),('50m_admin_0_boundary_lines_land','boundary',.024)
]:
    for feat in read(name):add(shape(feat['geometry']),kind,tolerance)
print('world geometry complete',flush=True)
for rec in shapefile.Reader(str(base/'roads-na.zip')).iterShapeRecords():
    r=rec.record
    if r['type'] not in ['Tollway','Freeway'] and not (r['type']=='Primary' and r['scalerank']<=6):continue
    add(shape(rec.shape.__geo_interface__),'road',.008)
def coord(pt):
    x,y=pt;return math.floor(x/size)*size,math.floor(y/size)*size
for f in sorted(read('10m_populated_places_simple'),key=lambda x:-x['properties']['pop_max']):
    p=f['properties'];lon,lat=f['geometry']['coordinates']
    if abs(lat)>85 or p['pop_max']<8000:continue
    x,y=coord([lon,lat]);cell(x,y).setdefault('place',[]).append([round(lon,3),round(lat,3),p['name'],p['pop_max']])
# Precise runway centerlines at airfields which actually appear as a flight endpoint.
src=cache_dir('surface')
fields={**json.load((src/'route-history.json').open())['airports'],**json.load((src/'flight-routes.json').open())['airports']}
for r in csv.DictReader(open(cache_dir('routes') / 'runways.csv')):
    if r['airport_ident'] not in fields or r['closed']=='1':continue
    try:
        ax,ay,bx,by=map(float,[r[k] for k in ('le_longitude_deg','le_latitude_deg','he_longitude_deg','he_latitude_deg')])
    except ValueError:continue
    x,y=coord([(ax+bx)/2,(ay+by)/2])
    cell(x,y).setdefault('runway',[]).append([round((ax-x)*1000),round((merc(ay)-merc(y))*1000),round((bx-x)*1000),round((merc(by)-merc(y))*1000)])
data=dict(tileDegrees=size,coordinateScale=1000,source='https://www.naturalearthdata.com/',airportSource='https://ourairports.com/data/',tiles=tiles)
dest.write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False))
print(dest.stat().st_size,'bytes;',len(tiles),'tiles')
