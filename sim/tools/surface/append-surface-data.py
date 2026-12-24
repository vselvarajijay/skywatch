"""Add date-matched surface traces and airfield geometry to the existing replay export."""
from workspace import cache_dir
import bisect
import csv
import gzip
import io
import json
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

DIR = cache_dir('surface')
ROOT = cache_dir('output')
DEST = ROOT / 'bay-airspace-data.zip'
T0 = datetime(2026,12,13,20,0,tzinfo=timezone.utc)
NEW_FILES = 'surface/'
MARKER = '\n## Airport surface replay\n'

tracks = json.loads(gzip.decompress((DIR/'tracks.json.gz').read_bytes()))
counts = Counter()
count_ids = Counter()
totals = Counter()
out = io.StringIO(newline='')
writer = csv.writer(out, lineterminator='\n')
writer.writerow(('timestamp_utc','seconds_since_noon_pst','airport_id','track_id','kind','emitter_category','classification_evidence','registration','type_designator','callsign','segment_start','latitude','longitude','ground_speed_kt','heading_deg_true'))
for tr in tracks:
    seen = False
    keys = [x[0] for x in tr['callsigns']]
    for seg in tr['segments']:
        first = True
        for t,lat,lon,speed,heading in seg:
            if not 0 <= t <= 10800:
                continue
            assert 36 < lat < 40 and -125 < lon < -120
            i = bisect.bisect_right(keys,t) - 1
            call = tr['callsigns'][i][1] if i >= 0 else None
            stamp = (T0 + timedelta(seconds=t)).isoformat(timespec='milliseconds').replace('+00:00','Z')
            writer.writerow((stamp,t,tr['airport'],tr['id'],tr['kind'],tr['category'],tr['evidence'],tr['registration'],tr['type'],call,int(first),lat,lon,speed,heading))
            counts[tr['airport'],tr['kind']] += 1
            totals[tr['kind']] += 1
            first = False
            seen = True
    if seen:
        count_ids[tr['airport'],tr['kind']] += 1
assert totals['aircraft']
csvdata = out.getvalue().encode()
with ZipFile(DEST) as before:
    oldread = before.read('README.md').decode().split(MARKER)[0].rstrip()
    notes = f"""{MARKER}
surface/observations.csv supplies {sum(totals.values()):,} additional airport-tagged ground position records ({totals['aircraft']:,} aircraft; {totals['vehicle']:,} ground vehicles; {totals['unknown']:,} unclassified). The input includes ground-only targets. Some reports overlap flight-observations.csv, which uses a different sampling interval.

One record is the first eligible ground position per 5-second bucket. Coordinates are observed longitude and latitude in decimal degrees. Speed is knots, and bearing is true degrees where available. ID is a text transponder/target identifier. Callsigns are the most recent reported identification in the observation series. Rows with segment_start=1 begin a separate continuous sequence. Use the exact timestamps to replay motion. Aircraft on the ground can be stopped, taxiing, or on a takeoff/landing roll. Targets lacking enough classification evidence have kind=unknown.

Ground reports were associated with the nearest catalogued Bay Area field within its search radius. Each circle extends 1,000 m beyond the farthest available FAA runway endpoint from the airport reference point, with a minimum radius of 1,100 m. These circles approximate airport grounds. Chronological segments break at a stale position or source leg change, airport change, transition out of the ground state, an implausible position jump, or a gap over 45 seconds.

In this extract 16 of the 34 catalogued fields have surface reports. All 13 confirmed vehicle IDs were observed at SFO (11 C1 and 2 C2). A C1 label identifies the vehicle's equipped category and says nothing about whether an emergency was in progress.

Operational coverage varies by receiver, emitter and airport. Ground equipment without a received identifying broadcast is absent from the vehicle class. FAA designates C1 and C2 for emergency and service vehicles respectively. Explicit vehicle type metadata can also identify ground equipment. Classifications and evidence are included in each row. FAA reference: https://www.faa.gov/documentlibrary/media/advisory_circular/ac_20-165b.pdf

The observation, classification and segmentation source is the adsb.lol daily release cited above. The derived surface observations are provided under ODbL 1.0. CSV rows exclude bracketing samples outside the requested three hours. The layout data and its dated source descriptions are in surface/layouts.json.gz and surface/layout-sources.json. Layouts are keyed by airport ID and contain named GeoJSON features in [longitude,latitude] order, optional label coordinates, and [west,south,east,north] extents. Data © OpenStreetMap contributors (ODbL 1.0, https://www.openstreetmap.org/copyright) and FAA Aeronautical Information Services. Where a geometry feature has status=closed it is mapped as closed in its source.
"""
    additions={'surface/observations.csv':csvdata}
    layouts_path = DIR/'layouts.json.gz'
    source_path = DIR/'layout-sources.json'
    for file, path in [('surface/layouts.json.gz',layouts_path),('surface/layout-sources.json',source_path)]:
        additions[file]=path.read_bytes()
    source = DIR/'surface-provenance.json'
    if source.exists(): additions['surface/tracks-metadata.json']=source.read_bytes()
    tmp=DEST.with_suffix('.new.zip')
    with ZipFile(tmp,'w',ZIP_DEFLATED, compresslevel=7) as after:
        after.writestr('README.md', oldread+'\n'+notes)
        for info in before.infolist():
            if info.filename!='README.md' and not info.filename.startswith(NEW_FILES):
                after.writestr(info,before.read(info))
        for file,data in additions.items(): after.writestr(file,data)
with ZipFile(tmp) as verify:
    assert verify.testzip() is None
    assert len(verify.namelist())==len(set(verify.namelist()))
    assert len(verify.read('surface/observations.csv').splitlines())==1+sum(totals.values())
    json.loads(gzip.decompress(verify.read('surface/layouts.json.gz')))
os.replace(tmp,DEST)
print(totals,count_ids,DEST.stat().st_size)
