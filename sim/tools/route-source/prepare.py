"""Filter reconstructed December 13 flight intervals against OurAirports runway geometry before use."""
from workspace import cache_dir
import csv, json, math, collections, datetime
from pathlib import Path
root=cache_dir('route-source')
result_path=cache_dir('surface') / 'route-history.json'
t0=datetime.datetime(2026,12,13,20,tzinfo=datetime.timezone.utc)
def secs(ts):
    return round((datetime.datetime.fromisoformat(ts.replace('Z','+00:00'))-t0).total_seconds(),1)
airports={}
for row in csv.DictReader((root/'airports.csv').open()):
    if row['type']=='closed' or not row['elevation_ft']:continue
    for key in [row['ident'],row['icao_code'],row['gps_code']]:
        if key:airports.setdefault(key,row)
runways=collections.defaultdict(list)
for row in csv.DictReader((root/'runways.csv').open()):
    if row['closed']=='1':continue
    try:runways[row['airport_ident']].append(tuple(float(row[c]) for c in ('le_longitude_deg','le_latitude_deg','he_longitude_deg','he_latitude_deg')))
    except ValueError:pass
bay={}
for ap in json.load(open(cache_dir('geo') / 'geo.json'))['airports']:
    bay[ap['id']]=ap
    if ap['icao']:bay[ap['icao']]=ap

def distance(lon,lat,runway):
    dx=111320*math.cos(math.radians(lat))
    x1,y1=(runway[0]-lon)*dx,(runway[1]-lat)*111320
    x2,y2=(runway[2]-lon)*dx,(runway[3]-lat)*111320
    vx,vy=x2-x1,y2-y1
    t=min(1,max(0,-(x1*vx+y1*vy)/(vx*vx+vy*vy or 1)))
    return math.hypot(x1+t*vx,y1+t*vy)
fields={};counts=collections.Counter()
def endpoint(s,pre):
    ident=s[pre+'_airport_ident']
    a=airports.get(ident)
    if not a:return None
    coords=s[pre+'_point']['coordinates']
    if len(coords)!=3 or coords[-1] is None:return None
    lon,lat,alt=coords
    elev=float(a['elevation_ft'])
    if not -1200<=alt-elev<=500:return None
    lines=runways.get(a['ident'])
    if lines:dist=min(distance(lon,lat,line) for line in lines)
    else:
        line=(float(a['longitude_deg']),float(a['latitude_deg']))*2
        dist=distance(lon,lat,line)
    # Limit drift with altitude, especially at nearby GA fields. QNH offsets
    # frequently make barometric altitudes ~300 ft negative in this recording.
    if dist > (1100 if lines else 480):return None
    code=a['iata_code'] or a['local_code'] or a['ident']
    fields[ident]={'code':bay.get(ident,{}).get('id',code),'name':bay.get(ident,{}).get('name',a['name'])}
    return ident
legs=collections.defaultdict(list)
for s in json.load((root/'result.json').open()):
    tstart,tend=secs(s['start_ts']),secs(s['end_ts'])
    if tend < -2700 or tstart>10800+2700 or tend-tstart<120 or s['point_count']<5:continue
    fr,to=endpoint(s,'start'),endpoint(s,'end')
    call=(s['callsign'] or '').upper().strip()
    # Keep intervals with no accepted airport as blockers for adjacent flights.
    legs[s['icao24'].lower()].append([tstart,tend,call,fr,to])
    if tend>=0 and tstart<=10800:counts[bool(fr),bool(to)]+=1
for l in legs.values():l.sort()
data={'source':'https://adsb.aero/api/docs','archive':'https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.13-planes-readsb-prod-0','airportData':'https://ourairports.com/data/','method':'Track-end estimates, matched by address, callsign and flight interval. Endpoints must be within 1,100 m of an open mapped runway, or 480 m of an airport with no runway geometry, and within -1,200 to +500 ft of field elevation by barometric altitude. Times are seconds after 20:00 UTC December 13, 2026. Rows are [start, end, callsign, departure ident, arrival ident].','airports':fields,'legs':legs}
result_path.write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False))
print('qualified legs (from,to):',counts,'fields',len(fields),'addresses',len(legs),'bytes',result_path.stat().st_size)
for h,l in legs.items():
    for row in l:
        if row[3]=='KSFO' and row[4] and row[0]<5400<row[1] and row[2].startswith('UAL'):print(h,row)
