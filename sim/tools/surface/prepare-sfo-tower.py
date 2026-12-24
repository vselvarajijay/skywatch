from workspace import cache_dir
from pathlib import Path
import json,math,xml.etree.ElementTree as ET
root=cache_dir('surface')
tree=ET.parse(root/'atc-map.osm')
nodes={n.get('id'):(float(n.get('lon')),float(n.get('lat'))) for n in tree.findall('node')}
ways={w.get('id'):w for w in tree.findall('way')}
def ring(id):
 return [nodes[n.get('ref')] for n in ways[id].findall('nd')][:-1]
def area_centroid(coords):
 x0,y0=coords[0]
 p=[(x-x0,y-y0) for x,y in coords]; n=len(p)
 terms=[a[0]*b[1]-b[0]*a[1] for a,b in zip(p,p[1:]+p[:1])]; scale=3*sum(terms)
 return (x0+sum((a[0]+b[0])*v for a,b,v in zip(p,p[1:]+p[:1],terms))/scale,y0+sum((a[1]+b[1])*v for a,b,v in zip(p,p[1:]+p[:1],terms))/scale)
ca=ring('554547693');sh=ring('462265110')
lon,lat=area_centroid(ca); east=111319.49079327358*math.cos(math.radians(lat))
def offset(coords):return [[round((x-lon)*east,3),round((y-lat)*111319.49079327358,3)] for x,y in coords]
data={'name':'SFO air traffic control tower','lon':round(lon,8),'lat':round(lat,8),'heightFt':221,'glazingStartM':60,'ribbonHeightFt':147,'shaftRingM':offset(sh),'cabRingM':offset(ca),'shaftCenterM':offset([area_centroid(sh)])[0],'sourceWays':[{'id':int(id),'version':int(ways[id].get('version')),'timestamp':ways[id].get('timestamp')} for id in ['462265110','554547693']],'sources':{'position':'https://www.openstreetmap.org/way/554547693','shaft':'https://www.openstreetmap.org/way/462265110','architecture':'https://www.hntb.com/projects/san-francisco-international/','heightAndRibbon':'https://www.flysfo.com/fil/node/15364','facade':'https://front.global/project/sfo-control-tower/'},'attribution':'© OpenStreetMap contributors, ODbL 1.0. SFO and project architects document the exterior shape and height. Curved cladding, glazing, mullions and rooftop aerials are visual approximations.'}
(root/'sfo-tower.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
print(data['lon'],data['lat'],data['shaftCenterM'],data['sourceWays'])
