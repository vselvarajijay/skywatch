from workspace import cache_dir
import re, concurrent.futures, urllib.request as u, xml.etree.ElementTree as ET, json, datetime
from pathlib import Path
B='https://noaa-goes18.s3.amazonaws.com/'
out=cache_dir('archive') / 'noaa'
out.mkdir(exist_ok=True)
products=['ABI-L2-ACHA2KMC','ABI-L2-ACMC','ABI-L2-CMIPC']
def stamp(k,typ):
 return datetime.datetime.strptime(re.search('_'+typ+'(\\d{13})(\\d)',k).group(1),'%Y%j%H%M%S').replace(tzinfo=datetime.timezone.utc)
def keys(pair):
 p,h=pair
 prefix=f'{p}/2026/347/{h:02}/OR_{p}-M6'
 if p=='ABI-L2-CMIPC': prefix+='C02'
 root=ET.fromstring(u.urlopen(B+'?list-type=2&prefix='+prefix,timeout=15).read())
 return [k.text for k in root.findall('.//{*}Key')]
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as e: files=sum(e.map(keys,[(p,h) for p in products for h in range(19,24)]),[])
base=datetime.datetime(2026,12,13,20,tzinfo=datetime.timezone.utc)
scenes=[]
for i in range(7):
 cutoff=base+datetime.timedelta(minutes=i*30)
 eligible=[k for k in files if stamp(k,'c')<=cutoff and stamp(k,'e')<=cutoff]
 grouped={}
 for k in eligible: grouped.setdefault(stamp(k,'s'),{})[k.split('/')[0]]=k
 scan=max(s for s in grouped if len(grouped[s])==len(products))
 group=grouped[scan]
 scenes.append(dict(offset=i*1800, valid=cutoff.isoformat(), scanStart=scan.isoformat(),scanEnd=max(stamp(k,'e') for k in group.values()).isoformat(), data={p:B+k for p,k in group.items()}))
(out/'scenes.json').write_text(json.dumps(scenes,indent=2))
def dl(url):
 dest=out/url.split('/')[-1]
 if dest.exists():return
 r=u.urlopen(url,timeout=45)
 with dest.with_suffix('.part').open('wb') as f:
  while b:=r.read(1024*1024): f.write(b)
 dest.with_suffix('.part').rename(dest)
 print(dest.name,round(dest.stat().st_size/1e6,1),flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as e:list(e.map(dl,[v for s in scenes for v in s['data'].values()]))
