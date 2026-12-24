"""Pack the nine 2025 Census county road-centerline files into spatially indexed chunks."""
from workspace import cache_dir
import base64, collections, gzip, json, math, pathlib, re
import shapefile
from shapely import LineString

BASE = cache_dir('surface')
counties = {'001':'Alameda','013':'Contra Costa','041':'Marin','055':'Napa','075':'San Francisco','081':'San Mateo','085':'Santa Clara','095':'Solano','097':'Sonoma'}
classes = {'S1100':0,'S1200':1,'S1630':2,'S1400':4,'S1640':4}
originX, originY, tileSize, resolution = -125, 38, 3072, 100000
merc = lambda lat: math.degrees(math.asinh(math.tan(math.radians(lat))))
def varint(n):
    out=bytearray()
    while n>=128:
        out.append((n & 127)|128); n >>=7
    out.append(n); return out
def zig(n): return 2*n if n>=0 else -2*n-1

def route_name(name):
    name=re.sub(r'^I-\s*(\d+)$', r'I-\1',name)
    name=re.sub(r'^US (?:Rte|Hwy)\s*(\d+)$',r'US \1',name)
    return re.sub(r'^State (?:Rte|Hwy)\s*(\d+)$',r'SR \1',name)
names=['']; lookup={'':0}; groups=collections.defaultdict(dict); seen=set(); counts=collections.Counter()

def pack(points,kind,name_id):
    a,b=points[0]; col=a//tileSize;row=b//tileSize
    key=(col,row)
    group=groups[key].setdefault(kind,bytearray());group.extend(varint(len(points))); group.extend(varint(name_id));group.extend(varint(a-col*tileSize));group.extend(varint(b-row*tileSize))
    for x,y in points[1:]:
        group.extend(varint(zig(x-a)));group.extend(varint(zig(y-b)));a,b=x,y
    counts[kind]+=1

stats={}
for county,name in counties.items():
    r=shapefile.Reader(str(BASE/'city-road-data'/f'{county}.zip'))
    n=0
    for shape_rec in r.iterShapeRecords():
        rec=shape_rec.record
        if rec['MTFCC'] not in classes: continue
        road=route_name(rec['FULLNAME'].strip()); k=classes[rec['MTFCC']]
        if re.search(r'\b(?:Taxiway|Runway)\b',road,re.I):continue
        if road not in lookup:lookup[road]=len(names);names.append(road)
        name_id=lookup[road]; src=shape_rec.shape;offsets=list(src.parts)+[len(src.points)]
        for start,end in zip(offsets,offsets[1:]):
            if end-start<2:continue
            line=LineString(src.points[start:end]);length=line.length
            kind=k
            if k==4 and road and length>=.016 and (road.endswith((' Rd',' Ave',' Blvd',' Hwy',' Way',' Pkwy',' St',' Expy',' Dr')) or 'Camino Real' in road): kind=3
            coords = line.simplify(.000033,preserve_topology=False).coords
            pts=[]
            for lon,lat in coords:
                p=(round((lon-originX)*resolution),round((merc(lat)-originY)*resolution))
                if not pts or pts[-1]!=p:pts.append(p)
            if len(pts)<2:continue
            # Census alternate route names sometimes have the same geometry.
            # Keep each physical line once within a road hierarchy.
            geom=tuple(pts if pts[0]<=pts[-1] else reversed(pts)); sig=hash((k,geom))
            if sig in seen:continue
            seen.add(sig);n+=1
            part=[pts[0]]
            for x2,y2 in pts[1:]:
                x1,y1=part[-1];steps=max(1,math.ceil(max(abs(x2-x1),abs(y2-y1))/500))
                for step in range(1,steps+1):
                    point=(round(x1+(x2-x1)*step/steps),round(y1+(y2-y1)*step/steps)); part.append(point)
                    a,b=part[0]
                    if point[0]//tileSize != a//tileSize or point[1]//tileSize != b//tileSize:
                        pack(part,kind,name_id);part=[point]
            if len(part)>1:pack(part,kind,name_id)
    print(name,n,flush=True);stats[name]=n
rows=[[x,y,*(base64.b64encode(g.get(i,b'')).decode() for i in range(5))] for (x,y),g in sorted(groups.items())]
meta={'title':'2025 TIGER/Line All Roads','publisher':'U.S. Census Bureau','source':'https://www2.census.gov/geo/tiger/TIGER2025/ROADS/','vintage':2025,'counties':stats,'classes':['primary road','secondary road','ramp','longer local road','local road / service drive'],'records':sum(stats.values()),'license':'U.S. government public domain','coordinateSystem':'Web Mercator degrees','tileSize':tileSize,'resolution':resolution,'origin':[originX,originY],'geometry':'Road centerlines, simplified to about three metres, tiled by first vertex with up to a 500-unit apron around each tile. Class blobs are base64; unsigned varint pointCount, nameId, firstX, firstY relative to tile origin, then zigzag varint dx,dy. No deck elevation supplied for bridges or interchanges.'}
(BASE/'city-roads-meta.json').write_text(json.dumps(meta,indent=2)); zipped=gzip.compress(json.dumps({'meta':meta,'names':names,'tiles':rows},separators=(',',':')).encode(),compresslevel=7,mtime=0);(BASE/'city-roads.json.gz').write_bytes(zipped)
print('Road features',sum(stats.values()),'Tiles',len(rows),'Pack bytes',len(zipped),'chunks',counts)
