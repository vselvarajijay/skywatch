"""Extract observed on-ground traces for the specified Bay Area airports."""
from workspace import cache_dir
import collections, csv, datetime, gzip, hashlib, json, math, pathlib, re, sys, tarfile
import orjson
from collections import Counter, defaultdict
root=cache_dir('surface')
air=cache_dir('airdata')
airports=json.loads((cache_dir('geo') / 'geo.json').read_text())['airports']
T0=datetime.datetime(2026,12,13,20,tzinfo=datetime.timezone.utc).timestamp()
def distance(lat,lon,lat2,lon2):
    return math.hypot((lat-lat2)*111194.9, (lon-lon2)*111194.9*math.cos(math.radians((lat+lat2)/2)))
cells=defaultdict(list)
for a in airports:
    limit=max([1100]+[distance(a['lat'],a['lon'],lat,lon)+1000 for r in a['runways'] for lon,lat in r])
    a['limit']=limit
    for lat in range(math.floor((a['lat']-.06)*10),math.floor((a['lat']+.06)*10)+1):
        for lon in range(math.floor((a['lon']-.08)*10),math.floor((a['lon']+.08)*10)+1):
            cells[lat,lon].append(a)
def assign(lat,lon):
    nearest=None
    best=1e20
    for a in cells.get((math.floor(lat*10),math.floor(lon*10)),[]):
        d=distance(lat,lon,a['lat'],a['lon'])
        if d<=a['limit'] and d<best: nearest=a['id']; best=d
    return nearest
def simple(val,ndigits):
    if val is None: return None
    v=round(val,ndigits)
    return int(v) if v==int(v) else v
def ground_type(obj, observed_categories):
    cat=observed_categories.most_common(1)[0][0] if observed_categories else None
    typ=(obj.get('t') or '').upper().strip()
    desc=(obj.get('desc') or '').upper().strip()
    if cat in ('C3','C4','C5','C6','C7') or typ=='TWR' or 'TRANSPONDER' in desc and 'FIXED' in desc:
        return 'obstacle',cat,''
    if cat in ('C1','C2'): return 'vehicle',cat,'emitter category'
    if typ in ('GRND','GND','VEH') or 'GROUND VEHICLE' in desc or 'SURFACE VEHICLE' in desc: return 'vehicle',cat,'database vehicle type'
    if cat in ('A1','A2','A3','A4','A5','A6','A7','B1','B2','B4','B6','B7'):
        return 'aircraft',cat,'emitter category'
    if typ and typ not in ('ZZZZ','UNKN','UNKNOWN','TEST'): return 'aircraft',cat,'database aircraft type'
    # Do not infer aircraft or vehicle solely from a hex/callsign, TIS-B address, or speed.
    return 'unknown',cat,''
def parse(obj):
    trace=obj.get('trace') or []
    if not trace:return []
    base=obj['timestamp']-T0
    if trace[0][0]+base>10890 or trace[-1][0]+base< -90:return []
    callsign=None; category=None
    data={}; group=None; last_bucket=None; previous_ap=None
    for s in trace:
        t=base+s[0]
        if t>10890:break
        if s[8] is not None:
            callsign=(s[8].get('flight') or '').strip() or None
            category=s[8].get('category')
        if t< -90: continue
        if s[6]&2: group=None
        if s[3]!='ground': group=None; continue
        if s[6]&1: group=None; continue
        airport=assign(s[1],s[2])
        if airport is None: group=None;continue
        rec=data.setdefault(airport,{'airport':airport,'id':obj['icao'],'registration':obj.get('r'),'type':obj.get('t'),'callsigns':[],'segments':[],'categories':Counter()})
        if category:rec['categories'][category]+=1
        bucket=math.floor(t/5)
        # Check explicit breaks before applying the sampling bucket.
        if group and airport==previous_ap and bucket==last_bucket: continue
        previous=group[-1] if group and airport==previous_ap else None
        if previous:
            dt=t-previous[0]
            if dt<=0:continue
            dist=distance(previous[1],previous[2],s[1],s[2])
            if dt>45 or dist>max(40,dt*125): group=None
        if group is None or previous_ap!=airport:
            group=[];rec['segments'].append(group)
        last_bucket=bucket;previous_ap=airport
        point=[simple(t,1),simple(s[1],6),simple(s[2],6),simple(s[4],1),simple(s[5],1)]
        group.append(point)
        if not rec['callsigns'] or callsign!=rec['callsigns'][-1][1]:rec['callsigns'].append([point[0],callsign])
    result=[]
    for r in data.values():
        counts=r.pop('categories')
        r['kind'],r['category'],r['evidence']=ground_type(obj,counts)
        if r['kind']=='obstacle': continue
        if not any(0<=p[0]<=10800 for l in r['segments'] for p in l):continue
        result.append(r)
    return result
records=[]
cnt=0
lon_re=re.compile(rb',\s*-12[123]\.')
with tarfile.open(fileobj=sys.stdin.buffer,mode='r|',bufsize=1024*1024) as tf:
    for m in tf:
        if not m.isfile() or '/trace_full_' not in m.name: continue
        cnt+=1
        raw=gzip.decompress(tf.extractfile(m).read())
        if b'"ground"' not in raw or not lon_re.search(raw):continue
        records.extend(parse(orjson.loads(raw)))
records.sort(key=lambda x:(x['airport'],x['id']))
(root/'tracks.json.gz').write_bytes(gzip.compress(orjson.dumps(records),compresslevel=9,mtime=0))
print('read',cnt,'traces; records',len(records))
for ap in sorted({r['airport'] for r in records}):
    lookup=[r for r in records if r['airport']==ap]
    print(ap,Counter(r['kind'] for r in lookup),Counter(r['category'] for r in lookup if r['kind']=='vehicle'), flush=True)
print('radial match cutoffs (m)',{a['id']:round(a['limit']) for a in airports})
