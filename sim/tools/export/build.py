from workspace import cache_dir
from bisect import bisect_right
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
import csv
import json
import io
import zipfile

air = cache_dir('airdata')
geo = cache_dir('geo')
weather_dir = cache_dir('weather')
satellite = cache_dir('archive') / 'satellite'
clouds = cache_dir('build') / 'clouds'
out = cache_dir('export')
workspace = cache_dir('output')
start = datetime(2026, 12, 13, 20, tzinfo=timezone.utc)
sources = json.loads((air / 'aircraft-final.json').read_text())
flight_csv = out / 'flight-observations.csv'
count = Counter()
with flight_csv.open('w', newline='') as f:
    writer = csv.writer(f,lineterminator='\n')
    writer.writerow(['timestamp_utc','seconds_since_noon_pst','track_id','registration','type_designator','callsign','segment_start','latitude','longitude','position_status','altitude_ft','ground_speed_kt','track_or_ground_heading_deg_true'])
    for src in sources:
        changes = src['callsigns']
        ctimes = [p[0] for p in changes]
        breaks = set(src['breaks'])
        first = True
        for sec, lat, lon, alt, gs, trk in src['points']:
            if not 0 <= sec <= 10800:
                continue
            change = bisect_right(ctimes, sec) - 1
            callsign = changes[change][1] if change >= 0 else None
            stamp = (start+timedelta(seconds=sec)).isoformat(timespec='milliseconds').replace('+00:00','Z')
            status = 'airborne' if isinstance(alt,(int,float)) else ('ground' if alt == 'ground' else 'unknown')
            writer.writerow([stamp,sec,src['id'],src['registration'],src['type'],callsign,int(first or sec in breaks),lat,lon,status,alt if status=='airborne' else None,gs,trk])
            count[status] += 1
            first=False
assert len(sources) == 1264 and sum(count.values()) == 175853

weather = json.loads((weather_dir / 'weather.json').read_text())
metar_csv = out / 'airport-weather.csv'
with metar_csv.open('w',newline='') as f:
    writer = csv.writer(f,lineterminator='\n')
    writer.writerow(['station_id','icao_id','county','latitude','longitude','timestamp_utc','minutes_since_noon_pst','prior_to_window','temperature_f','dewpoint_f','wind_from_deg_true','variable_wind','wind_speed_kt','wind_gust_kt','visibility_sm','altimeter_inhg','cloud_layers_json','weather_codes','raw_metar'])
    for station in weather['stations'].values():
        for obs in station['observations']:
            writer.writerow([station['station'],station['icao'],station['county'],station['lat'],station['lon'],obs['utc'],obs['minute'],int(obs['minute']<0),obs['temperatureF'],obs['dewpointF'],obs['windFromDeg'],int(obs['windVariable']),obs['windKt'],obs['gustKt'],obs['visibilityMi'],obs['altimeterInHg'],json.dumps(obs['clouds'],separators=(',',':')),' '.join(obs['weatherCodes']),obs['raw']])
sat = json.loads((satellite / 'satellite.json').read_text())
has_clouds = (clouds/'manifest.json').exists() and all((clouds/f'cloud-{i}.webp').exists() for i in range(7))
readme = f"""# San Francisco Bay Area flight and weather observations

December 13, 2026, noon through 3 p.m. Pacific Standard Time (20:00–23:00 UTC).
All CSV files use UTF-8 text with a header. Empty numeric fields denote missing observations.

## Flight observations

The 175,853 rows in flight-observations.csv comprise {count['airborne']:,} airborne, {count['ground']:,} ground and {count['unknown']:,} unknown-altitude observations. The 1,264 track IDs each have at least one airborne observation in this window. One track ID can cover multiple flight legs, and a single flight may be seen under more than one identifier. Coverage depends on receiver visibility. The bounding rectangle includes nearby approach corridors and overflights at 36.85° to 38.95° N and 123.65° to 121.15° W.

The regional extract contains the first eligible, non-stale position in each 10-second time bucket per aircraft. Actual timestamps are rounded to 0.1 second and coordinates to 0.00001°. Observations are grouped by track_id, then sorted by time. Reported positions can originate from ADS-B, ADS-R, TIS-B and multilateration. Known surface equipment and ground-only tracks were filtered. Ground observations from retained tracks are included.

- timestamp_utc is the observation instant. seconds_since_noon_pst starts at zero at noon local time. Both window endpoints are inclusive.
- track_id preserves the source transponder or target address. Import it as text to preserve leading zeroes. Registration and type_designator come from the source aircraft record, and callsign is the observed identification current at that position.
- segment_start is 1 at the first row for a track and the first point after a break. A break marks a new source leg, departure from the geographic extent, more than 90 seconds without a usable position, or a jump implying over 1,200 knots.
- latitude and longitude are decimal degrees. position_status is airborne, ground or unknown. altitude_ft is source-reported altitude, normally barometric and occasionally geometric. The extract does not distinguish the two references. ground_speed_kt is ground speed in knots. track_or_ground_heading_deg_true is clockwise from true north and represents ground track in flight or reported true heading on the ground.

Flight data © adsb.lol contributors. This derived flight database is available under the Open Database License v1.0. The license text is in ODbL-1.0.txt.
Source release: https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.13-planes-readsb-prod-0
Trace format: https://github.com/wiedehopf/readsb/blob/dev/README-json.md
License: https://opendatacommons.org/licenses/odbl/1-0/

## Airport inventory

airports.csv lists the 33 operating land airports and one seaplane base in Alameda, Contra Costa, Marin, Napa, San Francisco, San Mateo, Santa Clara, Solano and Sonoma counties, using the FAA cycle effective November 26, 2026. The inventory includes public, private and government facilities. Coordinates place each airport reference point in decimal degrees. Runway identifiers reflect the FAA register. Counts of runways with end coordinates are the number with both endpoints supplied. The scope excludes heliports. Some airports have no METAR station.
FAA source: https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/2026-11-26/

## Airport weather

airport-weather.csv includes 92 routine and special reports from 19 reporting stations during the replay window and the latest preceding report at each station. Use the last timestamp at or before the selected time. Rows with prior_to_window=1 supply noon conditions until a newer observation becomes available. Report frequency and age vary by station.

Temperature and dewpoint are °F. Wind direction is where the wind comes from, in degrees true. A variable_wind value of 1 means the report indicated variable direction. Wind speed and gusts are in knots. Visibility is in statute miles, and altimeter setting is in inches of mercury. cloud_layers_json preserves cloud cover codes and reported bases in feet above the station, from lowest to highest. raw_metar retains the report text.
Source: {weather['sourceUrl']}
Station metadata: {weather['metadataUrl']}

## Satellite imagery

satellite/satellite.json identifies seven NOAA GOES-18 ABI channel 2 visible-light scenes and provides acquisition times, original netCDF URLs, bounds and reprojection details. visible-0.webp through visible-6.webp are registered Web Mercator images. Half-hour playback offsets select the latest of these scans assigned to each frame, starting with a scan completed shortly before noon. A fixed brightness stretch is used across all seven. Land, water and cloud can all contribute to visible reflectance.
NOAA archive: https://registry.opendata.aws/noaa-goes/
"""
if has_clouds:
    readme += "\nThe clouds directory contains the seven cloud overlays used for the map. Its manifest describes the quality filter, cloud mask, visible imagery, geographic registration and scan times.\n"
(out/'README.md').write_text(readme)
zipname='bay-airspace-data.zip'
with zipfile.ZipFile(out/zipname,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=7) as z:
    for path in [out/'README.md',flight_csv,geo/'airports.csv',metar_csv,air/'ODbL-1.0.txt']:
        z.write(path,path.name)
    for path in sorted(satellite.iterdir()):
        if path.name == 'satellite.json' or path.match('visible-*.webp'):
            z.write(path,'satellite/'+path.name)
    if has_clouds:
        for path in [clouds/'manifest.json',*sorted(clouds.glob('cloud-*.webp'))]:
            z.write(path,'clouds/'+path.name)
with zipfile.ZipFile(out/zipname) as z:
    assert z.testzip() is None
    n_airports=sum(1 for _ in csv.DictReader(io.TextIOWrapper(z.open('airports.csv'))))
    observations=list(csv.DictReader(io.TextIOWrapper(z.open('airport-weather.csv'))))
    assert (n_airports,len(observations),sum(int(r['prior_to_window']) for r in observations)) == (34,111,19)
    last={}
    ids=set()
    for n,r in enumerate(csv.DictReader(io.TextIOWrapper(z.open('flight-observations.csv'))),1):
        sec=float(r['seconds_since_noon_pst'])
        assert 0<=sec<=10800 and last.get(r['track_id'],-1)<sec
        assert 36.85<=float(r['latitude'])<=38.95 and -123.65<=float(r['longitude'])<=-121.15
        assert r['segment_start'] == '1' or r['track_id'] in ids
        last[r['track_id']]=sec
        ids.add(r['track_id'])
    assert n==175853 and len(ids)==1264
(out/zipname).replace(workspace/zipname)
print(zipname, (workspace/zipname).stat().st_size, 'bytes;', dict(count), 'cloud overlays included', has_clouds)
