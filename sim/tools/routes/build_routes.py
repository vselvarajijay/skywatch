"""Identify observed flight legs for the replay from the full, dated ADS-B traces."""
from workspace import cache_dir
import collections,csv,datetime as dt,gzip,json,math,pathlib,sys
import orjson
from dataclasses import dataclass
from itertools import groupby
from functools import lru_cache
root=cache_dir('routes')
output=cache_dir('surface') / 'flight-routes.json'
t0=dt.datetime(2026,12,13,20,tzinfo=dt.timezone.utc).timestamp()
localcodes={r['faa_id']:r for r in csv.DictReader(open(cache_dir('geo') / 'airports.csv'))}
world={}
cells=collections.defaultdict(list)
for r in csv.DictReader(open(root/'airports.csv')):
 if r['type'] not in ('large_airport','medium_airport','small_airport','seaplane_base'):continue
 lat,lon=float(r['latitude_deg']),float(r['longitude_deg']); country=r['iso_country']
 local=localcodes.get(r['local_code']) if country=='US' else None
 code=r['iata_code'] or (r['local_code'] if country=='US' else None) or r['icao_code'] or r['ident']
 if local and abs(float(local['latitude'])-lat)<.03 and abs(float(local['longitude'])-lon)<.03:
  name=local['name'];code=local['faa_id']
 else:name=r['name']
 world[r['ident']]=dict(code=code,name=name,lat=lat,lon=lon,elev=float(r['elevation_ft'] or 0),rw=[],kind=r['type'])
 cells[math.floor(lat*4),math.floor(lon*4)].append(r['ident'])
for r in csv.DictReader(open(root/'runways.csv')):
 field=world.get(r['airport_ident'])
 if not field or r['closed']=='1':continue
 try:a,b,c,d=map(float,[r['le_latitude_deg'],r['le_longitude_deg'],r['he_latitude_deg'],r['he_longitude_deg']])
 except ValueError:continue
 field['rw'].append((a,b,c,d))
def distance(a,b,c,d):
 return math.hypot((a-c)*111.19,((b-d+180)%360-180)*111.19*math.cos(math.radians((a+c)*.5)))
def field_at(p,ground):
 lat,lon,alt=p.lat,p.lon,p.alt; la,lo=math.floor(lat*4),math.floor(lon*4)
 cosine=111.19*math.cos(math.radians(lat))
 result=[]
 for i in range(la-1,la+2):
  for j in range(lo-1,lo+2):
   for ident in cells[i,j]:
    ap=world[ident]; cd=distance(lat,lon,ap['lat'],ap['lon'])
    if cd>8 or (not ground and not -180<=alt-ap['elev']<=275):continue
    rd=99
    for a,b,c,d in ap['rw']:
     x=(b-lon)*cosine;y=(a-lat)*111.19
     dx=(d-b)*cosine;dy=(c-a)*111.19; fraction=max(0,min(1,-(x*dx+y*dy)/max(.000001,dx*dx+dy*dy)))
     rd=min(rd,math.hypot(x+dx*fraction,y+dy*fraction))
    if ground:
     radius={'large_airport':2.9,'medium_airport':1.55}.get(ap['kind'],.78)
     if rd>0.8 and cd>radius:continue
    elif rd>.75 and (ap['rw'] or cd>.70):continue
    result.append((min(rd,cd+.3),ident))
 if not result:return None
 result.sort()
 if len(result)>1 and abs(result[0][0]-result[1][0])<.17:return None
 return result[0][1]
@dataclass(slots=True)
class Fix:
 t:float;lat:float;lon:float;alt:object;speed:float;sign:str;leg:bool;vr:float
def fulltrace(files):
 # Both UTC releases include a trailing overlap around midnight.
 merged={}
 for filename in files:
  obj=orjson.loads(gzip.decompress(filename.read_bytes()));base=obj['timestamp']-t0;sign=''
  for s in obj['trace']:
   second=round(base+s[0],2)
   if second < -70000 or second>61000:continue
   if s[8] is not None:sign=(s[8].get('flight') or '').strip().upper()
   if s[6]&1 or s[3] is None:continue
   f=Fix(second,s[1],s[2],s[3],s[4],sign,bool(s[6]&2),s[7])
   if second not in merged or not merged[second].sign:merged[second]=f
 return sorted(merged.values(),key=lambda p:p.t)
def breaks(prev,f):
 dt=f.t-prev.t
 if f.leg:return True
 if dt<=0:return True
 dist=distance(prev.lat,prev.lon,f.lat,f.lon)
 if dist>max(5,dt*.6):return True
 if dt<240:return False
 if f.alt=='ground' and prev.alt=='ground':return dist>4
 if f.alt=='ground' or prev.alt=='ground':return dt>600 or dist>10
 if dt<900 and (f.alt>1500 and prev.alt>1500):return False
 return not (dt<7200 and min(f.alt,prev.alt)>10000 and f.sign and f.sign==prev.sign and
             240<dist/(dt/3600)/1.852<750)
def endpoint(fixes,grounds,outbound):
 primary=fixes[0] if outbound else fixes[-1]
 closest=(grounds[-1] if outbound else grounds[0]) if grounds else None
 # On-ground position must actually connect to a nearby airborne fix, within a few minutes.
 if closest and abs(closest.t-primary.t)<=240 and distance(closest.lat,closest.lon,primary.lat,primary.lon)<10:
  field=field_at(closest,True)
  if field and abs(primary.alt-world[field]['elev'])<=2400:
   return [field,round(closest.t,1),'g']
 # When no surface observation is available, require a very low fix on a runway and the correct trajectory.
 typ=1 if outbound else -1
 if len(fixes)>=3:
  window=fixes[:60] if outbound else fixes[-60:]
  diffs=[(p.alt-primary.alt,abs(p.t-primary.t)) for p in window if 6<=abs(primary.t-p.t)<=150]
  field=field_at(primary,False)
  if field and any(diff>=100 for diff,_ in diffs) and (primary.vr is None or primary.vr*typ>=-150):
   return [field,round(primary.t,1),'r']
 return None
def dominant(fixes):
 counts=collections.Counter(p.sign for p in fixes if p.sign)
 return counts.most_common(1)[0][0] if counts else ''
def legs_for(block):
 groups=[(g,list(rows)) for g,rows in groupby(block,key=lambda f:f.alt=='ground')]
 flights=[]
 for idx,(on,rows) in enumerate(groups):
  if on:continue
  if len(rows)<3 or rows[-1].t-rows[0].t<7:continue
  prev=groups[idx-1][1] if idx else []
  nxt=groups[idx+1][1] if idx+1<len(groups) else []
  from_=endpoint(rows,prev,True);to=endpoint(rows,nxt,False)
  if not (from_ or to):continue
  # Some transponders toggle air/ground while taxiing. Insist on an airborne
  # excursion relative to the transition fix before calling it a departure or landing.
  def clears_field(ref,outbound):
   if not ref:return None
   low=rows[0] if outbound else rows[-1]
   field=world[ref[0]]
   if any(p.alt-low.alt>=140 and p.alt-field['elev']>100 and
          distance(p.lat,p.lon,low.lat,low.lon)>.65 for p in rows):return ref
   if any(distance(p.lat,p.lon,field['lat'],field['lon'])>=5.0 and p.alt-field['elev']>250 for p in rows):return ref
   return None
  from_=clears_field(from_,True);to=clears_field(to,False)
  if not (from_ or to):continue
  sign=dominant(rows)
  # Long airborne spans with multiple airline flight numbers are suspect. Keep
  # just the time range supported by a single reported airline callsign.
  airsigns=collections.Counter(p.sign for p in rows if p.sign)
  if sum(n>max(8,len(rows)*.06) for s,n in airsigns.items())>1:continue
  start,end=rows[0].t,rows[-1].t
  # Include taxi/parking with corroborating flight identification. For unlabeled
  # aircraft, only accept surface movement close to the airborne transition.
  def extend(ground,outbound):
   edge=start if outbound else end; supported=edge
   for fix in (reversed(ground) if outbound else ground):
    dt=abs(fix.t-edge)
    if dt>5400 or (fix.sign and sign and fix.sign!=sign):break
    if dt>480 and (not fix.sign or not sign):continue
    supported=fix.t
   return supported
  start_ = extend(prev,True) if prev and from_ and from_[2]=='g' else start
  end_ = extend(nxt,False) if nxt and to and to[2]=='g' else end
  if end_ < -90 or start_>10890:continue
  flights.append(dict(start=round(start_,1),end=round(end_,1),airStart=round(start,1),airEnd=round(end,1),callsign=sign,**{'from':from_,'to':to}))
 return flights
def calculate():
 routes={};used=set()
 for f in sorted((root/'13').glob('*.json.gz')):
  other=root/'14'/f.name
  fixes=fulltrace([f]+([other] if other.exists() else []))
  legs=[];start=0
  for i in range(1,len(fixes)):
   if breaks(fixes[i-1],fixes[i]):
    if fixes[start].t<=10890 and fixes[i-1].t>=-90:legs.extend(legs_for(fixes[start:i]))
    start=i
  if fixes and fixes[start].t<=10890 and fixes[-1].t>=-90:legs.extend(legs_for(fixes[start:]))
  if not legs:continue
  for leg in legs:
   for key in ('from','to'):
    if leg[key]:used.add(leg[key][0])
  routes[f.name.split('.')[0]]=legs
 data={'version':1,'epoch':'2026-12-13T20:00:00Z','sources':['https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.13-planes-readsb-prod-0','https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.14-planes-readsb-prod-0','https://ourairports.com/data/'],'method':'Full-day transponder traces are split by recorded leg boundaries, observed ground contacts and coverage gaps. An airborne excursion above and away from the surface fix screens out transponder ground-state chatter. Matched surface and airborne observations identify the airfield used. A very low fix at a runway with a climb or descent can support an estimated endpoint in the absence of ground reception. Times are seconds relative to epoch. g = ground transition, r = runway track estimate. Airport entries are [display code, name], endpoint entries are [airport key, evidence time, method].','airports':{k:[world[k]['code'],world[k]['name']] for k in sorted(used)},'legs':routes}
 tmp=output.with_suffix('.tmp');tmp.write_bytes(orjson.dumps(data));tmp.replace(output)
 print('Processed',len(list((root/'13').glob('*.gz'))),'traces;',len(routes),'IDs with endpoint,',len(used),'airports',collections.Counter(int(l['from'] is not None)+int(l['to'] is not None) for rows in routes.values() for l in rows),flush=True)
if __name__=='__main__':calculate()
