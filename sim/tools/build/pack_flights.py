from workspace import cache_dir
from pathlib import Path
import json, gzip, math, bisect

base=cache_dir('build')
source=json.loads((cache_dir('airdata') / 'aircraft-final.json').read_bytes())
from encoding import track, compact_segment, count
full = list(map(track, source))
def save(name,data):
    f=base/name
    f.write_bytes(gzip.compress(json.dumps(data,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode(),compresslevel=9,mtime=0))
    return f.stat().st_size

full_size=save('flights-full.json.gz',full);print('full',full_size,count(full),flush=True)
for xy,alt in [(125,125),(200,200),(275,300),(400,400)]:
    small=[[*row[:4],[compact_segment(seg,xy,alt) for seg in row[4]],*row[5:]] for row in full]
    size=save('flights-inline.json.gz',small)
    print('inline',xy,alt,size,count(small),flush=True)
    if size<=350000:break
