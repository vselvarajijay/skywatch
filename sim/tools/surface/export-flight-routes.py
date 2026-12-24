"""Keep the downloadable route attribution and observations in sync with the replay."""
from workspace import cache_dir
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from tempfile import NamedTemporaryFile
from os import replace, chmod
base=cache_dir('surface')
archive=cache_dir('output') / 'bay-airspace-data.zip'
heading='## Flight routes and operator activity'
notes="""\n\n## Flight routes and operator activity

routes/flight-routes.json contains physical flight legs reconstructed from the December 13–14 adsb.lol global traces for transponders in the replay. Airport reference, flight interval, broadcast callsign, and source times are included. Evidence code g identifies a ground/report transition and r identifies a low-altitude runway-track estimate. Times are seconds relative to 20:00 UTC on December 13, 2026. Airport locations and runways use OurAirports. The source links and schema are included in the dataset.

routes/route-history.json contains additional date-specific trajectory episodes from adsb.aero, derived from adsb.lol. Endpoint estimates are screened against airport elevation and runway geometry. The replay matches transmitter, callsign (when reported) and flight time, screens surface matches against the selected airfield, retains unknown endpoints, and favors the observed route on conflicting estimates. adsb.lol contributor data is published under ODbL 1.0. https://adsb.aero/api/docs · https://www.adsb.lol/docs/open-data/historical/ · https://ourairports.com/data/

Replay operator names use broadcast ICAO callsigns and FAA JO 7340.2R. The active totals count unique identified aircraft in the recording area. The arrivals and departures count confirmed local ground transitions since noon. https://www.faa.gov/documentLibrary/media/Order/7340.2R_CNT_Bsc_dtd_10-29-26_Final.pdf
"""
notes+="""
routes/follow-traces.json.gz contains recorded positions from the full UTC-day adsb.lol archive for flight episodes intersecting the Bay during the three-hour replay. Only the selected aircraft uses these positions beyond the regional recording. Each record includes the transponder, callsign timeline, timestamps, position, altitude, speed, and ground track where available. Its metadata documents the encoding and coverage limits. ODbL 1.0. https://www.adsb.lol/docs/open-data/historical/

routes/follow-geography.json supplies the wider basemap for extended tracks. Public-domain Natural Earth cartography and OurAirports runway data supply geographic context. https://www.naturalearthdata.com/ · https://ourairports.com/data/
"""
with NamedTemporaryFile(dir=archive.parent,suffix='.zip',delete=False) as f:
    temp=Path(f.name)
try:
    with ZipFile(archive) as old, ZipFile(temp,'w',ZIP_DEFLATED,compresslevel=6) as out:
        for member in old.infolist():
            if member.filename.startswith('routes/'):continue
            contents=old.read(member)
            if member.filename=='README.md':
                contents=(contents.decode().split(heading,1)[0].rstrip()+notes).encode()
            out.writestr(member,contents)
        for name in ['flight-routes.json','route-history.json','follow-traces.json.gz','follow-geography.json']:
            out.write(base/name,'routes/'+name)
    with ZipFile(temp) as out:
        assert out.testzip() is None
        for name in ['flight-routes.json','route-history.json','follow-traces.json.gz','follow-geography.json']:
            assert out.read('routes/'+name)==(base/name).read_bytes()
    chmod(temp,0o644); replace(temp,archive)
finally:
    temp.unlink(missing_ok=True)
print('Verified and exported both route datasets.')
