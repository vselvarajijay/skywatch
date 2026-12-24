"""Extract terminal apron features whose OSM versions already existed during this replay."""
from workspace import cache_dir
from collections import defaultdict
from pathlib import Path
from urllib.request import Request, urlopen
import json, math
import xml.etree.ElementTree as ET
from shapely.geometry import LineString
from shapely.geometry.polygon import orient
from shapely.affinity import scale

root=cache_dir('surface')
url='https://api.openstreetmap.org/api/0.6/map?bbox=-122.396,37.608,-122.375,37.627'
cutoff='2026-12-13T20:00:00Z'
raw=root/'sfo-apron-map.xml'
if not raw.exists():
    req=Request(url,headers={'User-Agent':'BayAirspaceReplay/1.0 (SFO airport cartography)'})
    with urlopen(req,timeout=40) as response:raw.write_bytes(response.read())
xml=ET.parse(raw).getroot()
nodes={e.get('id'):e for e in xml.findall('node')}
meridian=111319.49
parallel=meridian*math.cos(math.radians(37.617))
def point(e):return [round(float(e.get('lon')),7),round(float(e.get('lat')),7)]
def distance(a,b):
    return math.hypot((a[0]-b[0])*parallel,(a[1]-b[1])*meridian)
bridges=[];stands=[];stops=[];doors=defaultdict(list)
for elem in xml:
    tags={t.get('k'):t.get('v') for t in elem.findall('tag')}
    kind=tags.get('aeroway');ref=tags.get('ref','').strip()
    if kind not in {'gate','jet_bridge','parking_position'} or elem.tag not in {'node','way'}:continue
    coords=[elem] if elem.tag=='node' else [nodes[n.get('ref')] for n in elem.findall('nd')]
    if any(n.get('timestamp','')>=cutoff for n in [elem,*coords]):continue
    vertices=[point(n) for n in coords]
    if elem.tag=='node' and kind=='gate' and ref:
        doors[ref].append((vertices[0],int(elem.get('id'))))
    elif elem.tag=='node' and kind=='parking_position':
        stops.append({'point':vertices[0],'ref':ref,'osm':int(elem.get('id'))})
    elif kind=='parking_position' and len(vertices)>1:
        stands.append({'line':vertices,'ref':ref,'osm':int(elem.get('id'))})
    elif kind=='jet_bridge' and len(vertices)>1:
        line=LineString(vertices)
        # OSM maps these as centerlines. Draw a 3 m wide corridor, with flat ends.
        metric=scale(line,xfact=parallel,yfact=meridian,origin=(0,0))
        footprint=metric.buffer(1.5,cap_style='flat',join_style='bevel')
        footprint=orient(scale(footprint,xfact=1/parallel,yfact=1/meridian,origin=(0,0)),sign=1)
        ring=[[round(x,7),round(y,7)] for x,y in list(footprint.exterior.coords)[:-1]]
        bridges.append({'line':vertices,'roof':ring,'ref':ref,'osm':int(elem.get('id'))})
gates=[]
for ref,choices in sorted(doors.items()):
    # If multiple levels/doors reference one gate, label the mapped door nearest its mapped bridge.
    nearby=[p for b in bridges if b['ref']==ref for p in [b['line'][0],b['line'][-1]]]
    if not nearby:nearby=[p for b in stands if b['ref']==ref for p in [b['line'][0],b['line'][-1]]]
    coord,osm=min(choices,key=lambda item:min((distance(item[0],p) for p in nearby),default=0))
    gates.append({'ref':ref,'lon':coord[0],'lat':coord[1],'osm':osm})
groups=[]
for prefix in sorted({g['ref'][0] for g in gates}):
    group=[g for g in gates if g['ref'][0]==prefix]
    groups.append({'ref':prefix,'lon':round(sum(g['lon'] for g in group)/len(group),7),'lat':round(sum(g['lat'] for g in group)/len(group),7)})
out={'source':url,'attribution':'© OpenStreetMap contributors, ODbL 1.0','versionFilter':'Each included OSM feature and its referenced nodes predates the start of the replay. Duplicate gate references across doors are consolidated.','cutoff':cutoff,'bridgeModel':'Mapped centerlines with illustrative 3 m width, 3.5 m floor and 6.2 m roof above airport elevation. Bridge positions are fixed scenery.','gates':gates,'groups':groups,'bridges':bridges,'stands':stands,'stops':stops}
target=root/'sfo-apron.json';target.write_text(json.dumps(out,separators=(',',':'),ensure_ascii=False))
print({k:len(out[k]) for k in ['gates','groups','bridges','stands','stops']},target.stat().st_size)
