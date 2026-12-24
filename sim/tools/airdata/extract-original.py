"""Extract the requested region from the uncompressed, split daily adsb.lol archive."""
from workspace import cache_dir
import sys, tarfile, gzip, re, math
from pathlib import Path
from collections import Counter
from datetime import datetime, timezone
import orjson
root = cache_dir('airdata')
t0 = datetime(2026,12,13,20,0,tzinfo=timezone.utc).timestamp()
tmax = 10800
pad = 90
lon_re = re.compile(rb',\s*-12[123]\.')
records = []
sources_all = Counter()
seen = Counter()
def parse(raw):
    obj=orjson.loads(raw)
    offset = obj['timestamp'] - t0
    if not obj.get('trace'): return
    if obj['trace'][0][0]+offset > tmax+pad or obj['trace'][-1][0]+offset < -pad: return
    points=[]
    sources=Counter()
    callsign=None
    category=None
    callsigns=[]
    labels=Counter()
    categories=Counter()
    breaks=[]
    last_bucket=None
    needs_break=False
    valid_air=False
    src_counts=Counter()
    for sample in obj['trace']:
        seconds = sample[0]+offset
        if seconds > tmax+pad: break
        extra=sample[8]
        if extra:
            callsign = (extra.get('flight') or '').strip() or None
            category = extra.get('category')
        if seconds < -pad: continue
        lat,lon,alt,gs,track,flags=sample[1:7]
        if not (36.85 <= lat <= 38.95 and -123.65 <= lon <= -121.15):
            needs_break=True
            continue
        if flags & 2: needs_break=True
        if flags & 1:
            continue
        if 0<=seconds<=tmax and isinstance(alt,(int,float)):
            valid_air=True
        bucket=math.floor(seconds/10)
        if bucket==last_bucket: continue
        last_bucket=bucket
        s=round(seconds,1)
        if s.is_integer(): s=int(s)
        if points:
            dt=s-points[-1][0]
            dx=(lon-points[-1][2])*math.cos(math.radians(lat))*60.1
            dy=(lat-points[-1][1])*60.0
            if dt<=0: continue
            if needs_break or dt>90 or math.hypot(dx,dy)*3600/dt>1200:
                breaks.append(s)
        needs_break=False
        if not callsigns or callsigns[-1][1]!=callsign:
            callsigns.append([s,callsign])
        if callsign: labels[callsign]+=1
        if category: categories[category]+=1
        src=sample[9] if len(sample)>9 else None
        if src: sources[src]+=1
        if 0<=s<=tmax and src: src_counts[src]+=1
        points.append([s,round(lat,5),round(lon,5),alt,gs,track])
    if not valid_air or not any(0<=p[0]<=tmax and isinstance(p[3],(int,float)) for p in points):
        if points: seen['no_airborne_position_in_window']+=1
        return
    category=categories.most_common(1)[0][0] if categories else None
    if category in {'C1','C2','C3','C4','C5','C6','C7'} or (obj.get('t') or '').upper() in {'GRND','GND','TWR','VEH'}:
        seen['ground_category']+=1
        return
    sources_all.update(src_counts)
    records.append(dict(id=obj['icao'],registration=obj.get('r'),type=obj.get('t'),description=obj.get('desc'),category=category,callsign=labels.most_common(1)[0][0] if labels else None,callsigns=callsigns,sources=list(sources),breaks=breaks,points=points))
with tarfile.open(fileobj=sys.stdin.buffer,mode="r|",bufsize=1024*1024) as archive:
    for member in archive:
        if not member.isfile() or '/trace_full_' not in member.name: continue
        seen['traces_read']+=1
        raw=gzip.decompress(archive.extractfile(member).read())
        if not lon_re.search(raw): continue
        parse(raw)
records.sort(key=lambda x:x['id'])
output=root/'aircraft-final.json'
output.write_bytes(orjson.dumps(records))
print('Archive stats',seen,'unique',len(records),'observations including padding',sum(len(r['points']) for r in records),'in-window',sum(sum(0<=p[0]<=tmax for p in r['points']) for r in records),'callsigned',sum(bool(r['callsign']) for r in records),'multi-callsigned',sum(len(set(c for _,c in r['callsigns'] if c))>1 for r in records),'source counts in-window',sources_all, flush=True)
