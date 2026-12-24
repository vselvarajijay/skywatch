"""Build a per-aircraft position source for following flights across the regional boundary."""
from workspace import cache_dir
import collections
import csv
import datetime
import gzip
import math
from pathlib import Path

try:
    import orjson as json
except ImportError:
    import json

root = cache_dir('routes')
out = cache_dir('surface') / 'follow-traces.json.gz'
epoch = datetime.datetime(2026, 12, 13, 20, tzinfo=datetime.timezone.utc).timestamp()
duration = 10800
west, south, east, north = -123.65, 36.85, -121.15, 38.95
surface = json.loads(gzip.decompress((cache_dir('surface') / 'tracks.json.gz').read_bytes()))
aircraft = json.loads((cache_dir('airdata') / 'aircraft-final.json').read_bytes())
allowed = {row['id'] for row in aircraft}
allowed.update(row['id'] for row in surface if row['kind'] == 'aircraft')
fields = json.loads((cache_dir('geo') / 'geo.json').read_bytes())['airports']

def distance_m(lat, lon, other_lat, other_lon):
    east_m = ((lon - other_lon + 180) % 360 - 180) * 111319 * math.cos(math.radians((lat+other_lat)/2))
    return math.hypot(east_m, (lat-other_lat)*111195)

def local(lat, lon):
    return south <= lat <= north and west <= lon <= east

# Reproduce the surface extractor's field assignment for local ground reports.
field_cells = collections.defaultdict(list)
for field in fields:
    lat, lon = field['lat'], field['lon']
    field['radius'] = max([1100] + [distance_m(lat,lon,y,x)+1000 for runway in field['runways'] for x,y in runway])
    for y in range(math.floor((lat-.06)*10), math.floor((lat+.06)*10)+1):
        for x in range(math.floor((lon-.08)*10), math.floor((lon+.08)*10)+1):
            field_cells[y,x].append(field)

def surface_airport(lat, lon):
    best, airport = math.inf, ''
    for field in field_cells.get((math.floor(lat*10),math.floor(lon*10)),()):
        d = distance_m(lat,lon,field['lat'],field['lon'])
        if d < best and d <= field['radius']:
            best, airport = d, field['id']
    return airport

# A remote airport name requires a dated ground transition, the same airframe,
# the appropriate side of takeoff/touchdown, and a location on the airport.
# These are the route builder's observed endpoints; track estimates do not qualify.
routes=json.loads((cache_dir('surface') / 'flight-routes.json').read_bytes())
catalog={}
for ap in csv.DictReader((root/'airports.csv').open()):
    ident=ap['ident']
    if ident in routes['airports'] and ap['type']!='closed':
        catalog[ident]=(float(ap['latitude_deg']),float(ap['longitude_deg']),
                        float(ap['elevation_ft']) if ap['elevation_ft'] else None,ap['type'])
runways=collections.defaultdict(list)
for r in csv.DictReader((root/'runways.csv').open()):
    ident=r['airport_ident']
    if ident not in catalog or r['closed']=='1':
        continue
    try:
        runways[ident].append(tuple(float(r[k]) for k in (
            'le_latitude_deg','le_longitude_deg','he_latitude_deg','he_longitude_deg')))
    except ValueError:
        pass
remote_elevations={}

def on_field(lat,lon,ident):
    y,x,elev,typ=catalog[ident]
    cd=distance_m(y,x,lat,lon)
    if cd>8000:
        return False
    if cd<{'large_airport':2900,'medium_airport':1550}.get(typ,780):
        return True
    lon_factor=111319*math.cos(lat*math.pi/180)
    for y1,x1,y2,x2 in runways[ident]:
        ax=(x1-lon)*lon_factor;ay=(y1-lat)*111195
        dx=(x2-x1)*lon_factor;dy=(y2-y1)*111195
        f=max(0,min(1,-(ax*dx+ay*dy)/max(1,dx*dx+dy*dy)))
        if math.hypot(ax+f*dx,ay+f*dy)<800:
            return True
    return False

def corroborated_field(hx,p):
    t,lat,lon=p[:3]
    fields=set()
    for leg in routes['legs'].get(hx,()):
        if not leg['start']<=t<=leg['end'] or (p[7] and leg['callsign'] and p[7]!=leg['callsign']):
            continue
        ref=leg['from'] if t<=leg['airStart'] else leg['to'] if t>=leg['airEnd'] else None
        if ref and ref[2]=='g' and ref[0] in catalog and on_field(lat,lon,ref[0]):
            fields.add(ref[0])
    if len(fields)!=1:
        return ''
    ident=fields.pop()
    code=routes['airports'][ident][0]
    if catalog[ident][2] is not None:
        remote_elevations[code]=catalog[ident][2]
    return code

def iter_legs(obj):
    # Boundaries are evaluated before downsampling. Temporary blanks in the
    # broadcast flight ID do not by themselves start a new physical flight.
    base = obj['timestamp']-epoch
    group = []
    sign = last_known_sign = None
    last_t = None
    seen_air = False
    ground_since = None
    pending_boundary = False
    for s in obj['trace']:
        t = round(base + s[0],1)
        if t > duration+90:
            break
        if s[8] is not None:
            sign = (s[8].get('flight') or '').strip().upper() or None
        pending_boundary |= bool(s[6] & 2)
        if t < -90 or s[6] & 1 or s[3] is None:
            continue
        if last_t is not None and t <= last_t:
            continue
        lat,lon = s[1:3]
        ground = s[3] == 'ground'
        dist = distance_m(lat,lon,group[-1][1],group[-1][2]) if group else 0
        dt = t-last_t if last_t is not None else 0
        new_callsign = sign and last_known_sign and sign != last_known_sign
        # Keep missing receptions as separate display segments even when the
        # same flight resumes. A long or physically implausible jump also
        # ends the flight association. Ground turnarounds split outbound legs.
        boundary = pending_boundary or new_callsign or dt > 1800 or dist > max(1400, dt*640)
        if seen_air and ground_since is not None and not ground and t-ground_since > 90:
            boundary = True
        if group and boundary:
            yield group
            group = []
            seen_air = False
            ground_since = None
            last_known_sign = None
        pending_boundary = False
        if ground:
            if ground_since is None:
                ground_since=t
        else:
            ground_since=None
            seen_air=True
        if sign:
            last_known_sign=sign
        # Ground observations report a ground flag. Preserve their separate
        # geometric altitude if the receiver supplied one.
        alt=(s[10] if len(s)>10 else None) if ground else s[3]
        group.append((t,lat,lon,alt,s[4],s[5],ground,sign))
        last_t=t
    if group:
        yield group

def compact(rows, ground):
    # Keep actual endpoints through a course change or touchdown. Within a
    # one-second bin ground data and a four-second bin air data, keep the first
    # report. Subsequent compression is allowed only where intermediate sampled
    # positions/speeds/altitudes are well represented by the line segment.
    if len(rows)<3:
        points=rows
    else:
        step=1.5 if ground else 4
        points=[rows[0]]
        for j,p in enumerate(rows[1:-1],1):
            must_keep=rows[j+1][0]-points[-1][0]>(45 if ground else 90)
            if p[0]-points[-1][0]>=step or must_keep:
                points.append(p)
        points.append(rows[-1])
    chosen=[points[0]]
    i=0
    while i<len(points)-1:
        last=i+1
        for j in range(i+2,len(points)):
            start,end=points[i],points[j]
            span=end[0]-start[0]
            if span>(15 if ground else 45):
                break
            for q in points[i+1:j]:
                f=(q[0]-start[0])/span
                lon_delta=(end[2]-start[2]+180)%360-180
                lat=start[1]+f*(end[1]-start[1])
                lon=start[2]+f*lon_delta
                if distance_m(lat,lon,q[1],q[2])>(8 if ground else 85):
                    break
                # Preserve missing measurements and changes of magnitude.
                valid=True
                for c,err in [(3,90),(4,8),(5,10)]:
                    a,b,value=start[c],end[c],q[c]
                    if a is None or b is None or value is None:
                        if not (a is None and b is None and value is None): valid=False
                        continue
                    diff=(b-a+180)%360-180 if c==5 else b-a
                    delta=a+f*diff-value
                    if c==5:delta=(delta+180)%360-180
                    if abs(delta)>err:valid=False
                if not valid:
                    break
            else:
                last=j
                continue
            break
        chosen.append(points[last])
        i=last
    return [[p[0],round(p[1]*10000),round(p[2]*10000),*p[3:6]] for p in chosen]

def segments(hx,group):
    current=[]
    previous=None
    for p in group:
        ground=p[6]
        key=('ground',surface_airport(p[1],p[2]) or corroborated_field(hx,p)) if ground else ('air','')
        if previous:
            dt=p[0]-previous[0]
            jump=distance_m(p[1],p[2],previous[1],previous[2])
            # Avoid false interpolation over true acquisition breaks and
            # dateline crossings in a map projection with fixed longitude.
            if key!=previous_key or dt>(45 if ground else 90) or jump>max(40 if ground else 1200,dt*(125 if ground else 615)) or abs(p[2]-previous[2])>180:
                yield previous_key,compact(current,previous[6])
                current=[]
        current.append(p)
        previous_key,previous=key,p
    if current:
        yield previous_key,compact(current,previous[6])

def run():
    tracks={}
    for hx in sorted(allowed):
        file=root/'13'/(hx+'.json.gz')
        if not file.exists():
            continue
        obj=json.loads(gzip.decompress(file.read_bytes()))
        callsigns,parts=[],[]
        for leg,group in enumerate(iter_legs(obj)):
            if not any(0<=p[0]<=duration and local(p[1],p[2]) for p in group):
                continue
            for p in group:
                if not callsigns or p[7]!=callsigns[-1][1]:
                    callsigns.append([p[0],p[7]])
            for (kind,field),points in segments(hx,group):
                if points[0][0]<=duration and points[-1][0]>=0:
                    parts.append([kind,field,points,leg])
        if parts:
            tracks[hx]=dict(reg=obj.get('r'),type=obj.get('t'),callsigns=callsigns,segments=parts)
    result=dict(source='https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.13-planes-readsb-prod-0',
        license='https://opendatacommons.org/licenses/odbl/1-0/',epoch='2026-12-13T20:00:00Z',
        durationSeconds=duration,bounds=[west,south,east,north],fieldElevations=remote_elevations,airportSource='https://ourairports.com/data/',
        schema='tracks keyed by transponder. callsigns=[seconds,reported ID]. segments=[air or ground, observed airport code or empty, points, episode ID within aircraft]. points=[seconds, latitude x 10000, longitude x 10000, altitude ft, ground speed kt, track/ground heading in degrees true]. A ground altitude is geometric where reported, otherwise null.',
        method='Recorded fixes for physical flight episodes intersecting the Bay footprint during the replay. Includes up to 90 seconds of boundary support. Stale reports are excluded. Segments break at explicit flight boundaries, changes in ground state, position discontinuities and report gaps exceeding 90 seconds airborne or 45 seconds on the ground. Episode IDs distinguish other flights on the same airframe. Remote ground airport codes require the same dated flight, a recorded ground transition and corroborating OurAirports runway or airport proximity. fieldElevations are reference elevations in feet MSL. These supplemental positions are independent of regional activity counts.',tracks=tracks)
    buf=json.dumps(result)
    if isinstance(buf,str):buf=buf.encode()
    temp=out.with_suffix('.tmp')
    temp.write_bytes(gzip.compress(buf,compresslevel=7,mtime=0))
    temp.replace(out)
    print(len(tracks),'tracks;',sum(len(t['segments']) for t in tracks.values()),'segments;',sum(len(s[2]) for t in tracks.values() for s in t['segments']),'points;',out.stat().st_size,'gz bytes',flush=True)

if __name__=='__main__':
    run()
