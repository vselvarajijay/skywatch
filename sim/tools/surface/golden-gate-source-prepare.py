from workspace import cache_dir
from pathlib import Path
from math import cos,radians,hypot
import xml.etree.ElementTree as ET
from bisect import bisect
from datetime import datetime,timezone
import json, hashlib
source=(cache_dir('surface') / 'golden-gate-source')/'bridge.osm'
root=ET.parse(source); cutoff='2026-12-13T20:00:00Z'
nodes={n.get('id'):n for n in root.iter('node')}
ways={w.get('id'):w for w in root.iter('way')}
def tags(obj):return {t.get('k'):t.get('v') for t in obj.findall('tag')}
def points(w):
 assert w.get('timestamp')<=cutoff,w.get('id')
 n=[nodes[x.get('ref')] for x in w.findall('nd')]
 assert all(e.get('timestamp')<=cutoff for e in n)
 return [[float(e.get('lon')),float(e.get('lat'))] for e in n]
towers=[]
for w in ways.values():
 t=tags(w)
 if 'man_made' not in t and t.get('bridge:support')!='pylon':continue
 if t.get('building:part')!='yes' or t.get('bridge:support') not in ['pier','pylon']:continue
 ring=points(w)
 if len(ring)<4:continue
 xx,yy=zip(*ring)
 l=(min(xx)+max(xx))*.5;la=(min(yy)+max(yy))*.5
 if min(abs(la-37.814015),abs(la-37.82550))>.00012 or l < -122.480 or l> -122.477:continue
 lo=float(t.get('min_height','0'));hi=float(t['height']);ring=ring[:-1]
 if hi==225:hi=227 # includes the tower saddle cap
 towers.append({'id':int(w.get('id')),'lo':lo,'hi':hi,'ring':ring,'role':'pier' if t.get('bridge:support')=='pylon' else 'brace' if max(xx)-min(xx)>.00019 else 'tower'})
roads=[[],[]];roadIds=[]
for w in ways.values():
 t=tags(w)
 if t.get('name')=='Golden Gate Bridge' and t.get('highway')=='motorway' and t.get('bridge')=='yes' or (w.get('id') in ['1560010151','1560010152']):
  pts=points(w);roadIds.append(int(w.get('id')));roads[int(pts[-1][1]>pts[0][1])].extend(pts)
for road in roads: road.sort(key=lambda p:p[1])
def interp(l,road):
 idx=max(1,min(len(road)-1,bisect([p[1] for p in road],l)));(x0,y0),(x1,y1)=road[idx-1:idx+1];f=(l-y0)/(y1-y0);return x0+max(0,min(1,f))*(x1-x0)
low=37.8081;high=37.832302
lats=sorted(set([low,high,37.810956,37.80994,37.828592,37.829489,37.8140144,37.8255026]+[p[1] for r in roads for p in r if low<p[1]<high]))
center=[[round(sum(interp(y,r) for r in roads)*.5,7),y] for y in lats]
lengths=[0.]
for a,b in zip(center,center[1:]): lengths.append(lengths[-1]+hypot((a[0]-b[0])*88060,(a[1]-b[1])*110990))
at=lambda y:round(lengths[lats.index(y)],1)
meta={'name':'Golden Gate Bridge','centerline':center,'towerParts':towers,'stations':{'start':0,'archStart':at(37.80994),'southAnchor':at(37.810956),'southTower':at(37.8140144),'northTower':at(37.8255026),'northAnchor':at(37.828592),'northAnchorEnd':at(37.829489),'end':round(lengths[-1],1)},'widthM':27.4,'towerTopM':227,'deckAtTowerM':75.,'deckAtMidspanM':82.6,'hangerPitchM':15.24,'cableWidthM':.92,'mainSpanM':1280,'roadLamps':128,'cableLightsPerCable':8,'sources':{'dimensions':'https://www.goldengate.org/bridge/history-research/statistics-data/design-construction-stats/','deckProfile':'https://www.goldengate.org/faq/','lighting':'https://www.goldengate.org/bridge/history-research/bridge-features/color-art-deco-styling/','fortPointArch':'https://www.goldengate.org/exhibits/fort-point-arch/','geography':'https://www.openstreetmap.org/way/537838948','towerParts':'https://www.openstreetmap.org/way/1329545860','attribution':'https://www.openstreetmap.org/copyright'},'sourceWays':roadIds,'vintage':'OpenStreetMap road alignment and mapped tower volumes with timestamps before 2026-12-13T20:00:00Z; maximum retrieved source dates by feature are November 2026.','method':'Road axis averaged from both mapped carriageways. Tower pier, stepped shafts and four upper crossbeams use OpenStreetMap building-part rings and elevations. Suspension cables, deck camber, trusses, piers and Fort Point Arch use idealized geometry. The static night view illustrates permanent warm roadway lights, sixteen main-cable lamps, red tower markers and tower floodlighting documented by the Golden Gate Bridge, Highway and Transportation District. Lamp placement and brightness are approximate, not measured on the replay date.','attribution':'© OpenStreetMap contributors, ODbL 1.0. Bridge dimensions and lighting reference: Golden Gate Bridge, Highway and Transportation District.'}
path=source.parent.parent/'golden-gate.json';path.write_text(json.dumps(meta,separators=(',',':'))+'\n')
print(path.stat().st_size,len(center),len(towers),meta['stations'])
print('tower centers',[center[lats.index(y)] for y in [37.8140144,37.8255026]])
