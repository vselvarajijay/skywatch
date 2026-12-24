from workspace import cache_dir
from pathlib import Path
import gzip,json,math,struct
from encoding import track, compact_segment, count
base = cache_dir('build')
source = json.loads((cache_dir('airdata') / 'aircraft-final.json').read_bytes())
full = list(map(track, source))
def vi(b,v):
    while v>=128:
        b.append((v&127)|128);v>>=7
    b.append(v)
def binpack(small):
    head=json.dumps([[*r[:4],[len(s) for s in r[-1]]] for r in small],separators=(',',':')).encode()
    b=bytearray(struct.pack('<I',len(head))+head)
    for col in range(6):
        for r in small:
            for s in r[-1]:
                prev=0
                for p in s:
                    if p[col] is None:
                        vi(b,0);continue
                    val=round(p[col]*10 if col in (0,4,5) else p[col])
                    diff=val-prev;prev=val
                    vi(b,1+(diff*2 if diff>=0 else -diff*2-1))
    return gzip.compress(b,9,mtime=0)
for xy,alt in [(90,100),(125,125),(175,175),(200,200),(250,250)]:
    small=[[*row[:4],[compact_segment(seg,xy,alt) for seg in row[4]]] for row in full]
    packed=binpack(small)
    print('binary',xy,alt,len(packed),count(small),flush=True)
    if len(packed)<350000:
        (base/'flights-inline.bin.gz').write_bytes(packed)
        break
