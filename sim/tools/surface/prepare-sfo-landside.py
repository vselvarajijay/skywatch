from workspace import cache_dir
from pathlib import Path
import json, math, re
import xml.etree.ElementTree as ET
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union
d=cache_dir('surface')
root=ET.parse(d/'sfo-terminal-area.osm').getroot()
cutoff='2026-12-13T23:00:00Z'
nodes={x.get('id'):x for x in root.findall('node')}
ways={x.get('id'):x for x in root.findall('way')}
tags=lambda el:{t.get('k'):t.get('v') for t in el.findall('tag')}
def coords(w):
    n=[nodes.get(nd.get('ref')) for nd in w.findall('nd')]
    if w.get('timestamp')>cutoff or any(p is None or p.get('timestamp')>cutoff for p in n): return []
    return [[round(float(p.get('lon')),6),round(float(p.get('lat')),6)] for p in n]
roads=[]; rail=[]; garages=[]
for w in ways.values():
    t=tags(w)
    if t.get('railway')=='monorail':
        line=coords(w)
        if len(line)>1: rail.append(line)
    if t.get('highway') and t.get('name') in ('Arrivals','Departures','Airport Access Road','Terminal 2 Turnaround','Terminal 1 Turnaround','T-1 Turnaround','T-2 Turnaround','T-4 Turnaround','South Link Road','North Link Road') and t.get('tunnel') != 'yes':
        line=coords(w)
        if len(line)>1: roads.append({'line':line,'level':int(t.get('layer',0))})
for el in [*ways.values(),*root.findall('relation')]:
    t=tags(el)
    if t.get('parking')!='multi-storey' or not t.get('name') or el.get('timestamp')>cutoff: continue
    if el.tag=='way':
        xy=coords(el);ps=[Polygon(xy)] if len(xy)>3 else []
    else:
        members=el.findall('member')
        if any(m.get('ref') not in ways or len(coords(ways[m.get('ref')]))<2 for m in members):continue
        def group(role):
            lines=[LineString(coords(ways[m.get('ref')])) for m in members if m.get('role')==role]
            return unary_union(list(polygonize(lines)))
        footprint=group('outer').difference(group('inner'))
        ps=footprint.geoms if footprint.geom_type=='MultiPolygon' else [footprint]
    for poly in ps:
        if poly.is_empty:continue
        from shapely.geometry.polygon import orient
        poly=orient(poly,sign=1)
        rings=[[[round(x,6),round(y,6)] for x,y in r.coords[:-1]] for r in [poly.exterior,*poly.interiors]]
        west,south,east,north=poly.bounds
        h=float(t['height']) if 'height' in t else int(t['building:levels'])*3
        lat=(south+north)/2
        garages.append(dict(kind='parking',name=t['name'],height=h,method='tag' if 'height' in t else 'levels',levels=int(t.get('building:levels',0)),base=0,cx=(west+east)/2,cy=lat,radius=math.hypot(east-west,(north-south)/math.cos(math.radians(lat)))/2,rings=rings))
out=dict(roads=roads,airtrain=rail,garages=garages,source='© OpenStreetMap contributors, ODbL. SFO terminal area OSM objects with way or relation and referenced node versions at or before December 13, 2026 23:00 UTC. AirTrain alignment and named public terminal roads are drawn schematically. Garage heights in metres are mapped or estimated at 3 m per mapped level.')
(d/'sfo-landside.json').write_text(json.dumps(out,separators=(',',':')))
print(len(roads),len(rail),[g['name'] for g in garages])
