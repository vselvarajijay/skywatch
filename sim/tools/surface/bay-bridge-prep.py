from workspace import cache_dir
from pathlib import Path
import urllib.request,xml.etree.ElementTree as E
from concurrent.futures import ThreadPoolExecutor
D=cache_dir('surface');boxes=[
 (-122.391,37.782,-122.380,37.793),
 (-122.381,37.785,-122.363,37.801),
 (-122.365,37.793,-122.353,37.812),
 (-122.355,37.808,-122.34,37.818),
 (-122.342,37.812,-122.322,37.824),
 (-122.324,37.819,-122.303,37.832),(-122.379,37.797,-122.359,37.812),(-122.362,37.812,-122.345,37.822),(-122.394,37.783,-122.388,37.789)]
def fetch(z):
 i,box=z;p=D/f'bay-span-{i}.osm'
 if not p.exists():
  url='https://api.openstreetmap.org/api/0.6/map?bbox='+','.join(str(v) for v in box)
  p.write_bytes(urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'BayReplay/1.0 (public bridge scenery)'}),timeout=22).read())
 return p
paths=list(ThreadPoolExecutor(4).map(fetch,enumerate(boxes)))
nodes={};ways={}
for path in paths:
 d=E.parse(path)
 for e in d.getroot():
  if e.tag=='node':nodes[int(e.get('id'))]=e
  elif e.tag=='way':ways[int(e.get('id'))]=e
def tags(e):return {v.get('k'):v.get('v') for v in e.findall('tag')}
def nxy(e):return [float(e.get('lon')),float(e.get('lat'))]
def points(e):return [nxy(nodes[int(n.get('ref'))]) for n in e.findall('nd') if int(n.get('ref')) in nodes]
for e in [*ways.values(),*nodes.values()]:
 t=tags(e)
 if ('bridge:support'in t) or ('bridge:structure'in t and t['bridge:structure']!='beam') or (t.get('man_made')in ('tower','bridge') and ('Bridge' in t.get('name','') or t.get('tower:type')=='suspension')) or (t.get('highway')=='motorway' and '80' in t.get('ref','') and t.get('bridge')):
  c=points(e) if e.tag=='way' else [nxy(e)]
  if c:print(e.tag,e.get('id'),len(c),*[round(sum(q[j] for q in c)/len(c),6) for j in [0,1]],{k:v for k,v in t.items() if k in ('bridge:support','bridge:structure','man_made','name','height','bridge','ele','highway','ref','layer')})
