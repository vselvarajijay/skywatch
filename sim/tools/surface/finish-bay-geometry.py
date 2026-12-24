from workspace import cache_dir
from pathlib import Path
import json,math
import xml.etree.ElementTree as E
D=cache_dir('surface')
def tags(e):return {v.get('k'):v.get('v') for v in e.findall('tag')}
def nxy(e):return (float(e.get('lon')),float(e.get('lat')))
nodes={};ways={}
for path in D.glob('bay-span-*.osm'):
 d=E.parse(path)
 for e in d.getroot():
  if e.tag=='node':nodes[int(e.get('id'))]=e
  elif e.tag=='way':ways[int(e.get('id'))]=e
def points(e):return [nxy(nodes[int(v.get('ref'))]) for v in e.findall('nd') if int(v.get('ref')) in nodes]

def center(w):
 p=points(ways[w]);return [round((min(v[i] for v in p)+max(v[i] for v in p))/2,7) for i in (0,1)]
western=[center(w) for w in [1136339258,236373807,432712476,432712477,236374789,432712478,432712479,1136339259]]
north=sorted(set(p for w in [497579295,929579737,236348360,236348361] for p in points(ways[w])))
south=sorted(set(p for w in [52527662,1212176124,237731428] for p in points(ways[w])))
def interp(coords,x):
 if x<=coords[0][0]:return coords[0][1]
 for a,b in zip(coords,coords[1:]):
  if x<=b[0]:return a[1]+(x-a[0])/(b[0]-a[0])*(b[1]-a[1])
 return coords[-1][1]
xs=sorted(set(p[0] for row in (north,south) for p in row if min(north[0][0],south[0][0])<=p[0]<=min(north[-1][0],south[-1][0])))
middle=[[x,round((interp(north,x)+interp(south,x))/2,7)] for x in xs]
def filter_line(line,dist=4):
 from shapely import LineString
 return [list(map(lambda v:round(v,7),p)) for p in LineString(line).simplify(dist/110000).coords]
xscale=111319*math.cos(math.radians(37.8));yscale=111319
point=center(237735191)
sources=[
 {'title':'OpenStreetMap bridge alignments and mapped supports','url':'https://www.openstreetmap.org/way/1011568818','date':'2026-12-13','wayIds':[1136339258,236373807,432712476,432712477,236374789,432712478,432712479,1136339259,8921938,237735191,497579295,929579737,236348360,236348361,52527662,1212176124,237731428]},
 {'title':'U.S. Geological Survey, West Bay crossing elevation, Figure D2','url':'https://pubs.usgs.gov/circ/1987/0947/report.pdf#page=39'},
 {'title':'Metropolitan Transportation Commission, eastern self-anchored suspension span elevation','url':'https://files.mtc.ca.gov/library/pub/28602.pdf#page=191'},
 {'title':'Metropolitan Transportation Commission, Bay Bridge','url':'https://mtc.ca.gov/operations/programs-projects/bridges/san-francisco-oakland-bay-bridge'},
 {'title':'Illuminate, The Bay Lights','url':'https://illuminate.org/projects/thebaylights/'},
]
for id in sources[0]['wayIds']:
 w=ways[id];dates=[v.get('timestamp') for v in [w]+[nodes[int(e.get('ref'))] for e in w.findall('nd')]];assert max(dates)<'2026-12-14', (id,max(dates))
d={'name':'San Francisco–Oakland Bay Bridge','centerline':western+filter_line(middle),'deckCorridors':[{'line':western,'widthM':20},{'line':filter_line(north),'widthM':26},{'line':filter_line(south),'widthM':28}], 'westSupportPoints':western,'westDeckZ':[50,58,66,76,79,76,66,57],'eastTower':point,'eastCenterline':filter_line(middle,1),'eastWidths':[26,28],'sources':sources,'description':'Two connected western suspension bridges and a single-tower self-anchored eastern crossing with twin skyway decks. Mapped deck centerlines and support centers; deck profiles, member cross-sections, cable sag and lamp spacing approximated. The western north-side LED art, relit March 20, 2026, uses a representative static pattern in night preview.'}
(D/'bay-bridge.json').write_text(json.dumps(d,separators=(',',':')))
print('West',western,'East',point)
