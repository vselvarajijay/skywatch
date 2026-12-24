"""Select exterior mast symbols from the OSM airport extent, as of the replay date."""
from workspace import cache_dir
from pathlib import Path
import json
import xml.etree.ElementTree as ET
root=cache_dir('surface')
cutoff='2026-12-13T23:00:00Z'
elements={}
for tile in sorted(root.glob('sfo-tile-*.osm')):
    for e in ET.parse(tile).getroot():
        if 'id' in e.attrib: elements[(e.tag,e.get('id'))]=e
boundary=elements['way','545819287']
assert boundary.get('timestamp') <= cutoff
coords=lambda node:(float(node.get('lon')),float(node.get('lat')))
outline=[coords(elements['node',n.get('ref')]) for n in boundary.findall('nd')]
def inside(x,y):
    state=False
    for (a,b),(c,d) in zip(outline,outline[1:]):
        if (b>y)!=(d>y) and x<(c-a)*(y-b)/(d-b)+a:state=not state
    return state
masts=[]
for (kind,osm_id),e in sorted(elements.items()):
    if e.get('timestamp','')>cutoff or kind!='node':continue
    tags={t.get('k'):t.get('v') for t in e.findall('tag')}
    if tags.get('man_made')!='mast' or tags.get('tower:type')!='communication':continue
    lon,lat=coords(e)
    if not inside(lon,lat):continue
    measured=float(tags['height']) if tags.get('height','').replace('.','',1).isdigit() else None
    masts.append(dict(lon=lon,lat=lat,heightM=measured,source='node/'+osm_id))
data={'field':'SFO','source':'© OpenStreetMap contributors (ODbL 1.0). Mapped freestanding communications masts within the SFO aerodrome boundary. Source features last edited before the replay date.','heightNote':'Masts without a mapped height use a 12 m schematic pole. Mast appearance is illustrative.','schematicHeightM':12,'masts':masts}
assert len(masts)==6 and all(b['heightM'] is None for b in masts)
(root/'sfo-masts.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
print('Prepared',len(masts),'masts; mapped heights:',sum(b['heightM'] is not None for b in masts))
