from workspace import cache_dir
from pathlib import Path
import json,gzip,tarfile,time,sys,hashlib,re,urllib.request
from collections import Counter
root=cache_dir('routes')
ids={r['id'] for r in json.load(open(cache_dir('airdata') / 'aircraft-final.json'))}
ids.update(r['id'] for r in json.load(gzip.open(cache_dir('surface') / 'tracks.json.gz')) if r['kind']=='aircraft')
print('Selected',len(ids),'transponders',flush=True)
class Archive:
 def __init__(self,items):
  self.items=iter(items);self.handle=None;self.remaining=0
 def read(self,n):
  result=b''
  while n>0:
   if not self.remaining:
    if self.handle:self.handle.close()
    try:path,self.remaining=next(self.items)
    except StopIteration:break
    if path.stat().st_size != self.remaining: raise ValueError(f"Incomplete archive part {path}")
    self.handle=path.open('rb')
   b=self.handle.read(min(self.remaining,n))
   if not b: raise EOFError(self.handle.name)
   result+=b;n-=len(b);self.remaining-=len(b)
  return result
def extract(day,assets):
 out=root/str(day);out.mkdir(exist_ok=True)
 src=Archive([(root/(f'day{day}.'+asset['name'].split('.')[-1]),asset['size']) for asset in sorted(assets, key=lambda a:a['name'])])
 count=0
 archive=tarfile.open(fileobj=src,mode='r|',bufsize=1024*1024)
 for rec in archive:
  match=re.search(r'/trace_full_(.+)\.json(?:\.gz)?$',rec.name)
  if match and match[1] in ids:
   (out/(match[1]+'.json.gz')).write_bytes(archive.extractfile(rec).read());count+=1
 print(day,count,'raw traces retained',flush=True)
for day in [13,14]:
 rel=json.load(open(cache_dir('airdata') / 'release.json')) if day==13 else json.load((root / 'release-14.json').open())
 extract(day,rel['assets'])
