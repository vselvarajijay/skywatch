"""Archive Dulles METARs for the replay, including the last report before noon."""
import csv
import io
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

OUTPUT = Path(__file__).resolve().parents[2] / 'data/build/iad-weather.json'
START = datetime(2026, 12, 13, 17, tzinfo=timezone.utc)
DURATION = 10800
PARAMS = dict(station='IAD', network='VA_ASOS', year1=2026, month1=12, day1=13,
              year2=2026, month2=12, day2=14, data=['metar', 'tmpc', 'drct', 'sknt', 'vsby'],
              tz='Etc/UTC', format='onlycomma', report_type=[3, 4])
URL = 'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?' + urlencode(PARAMS, doseq=True)


def number(value):
    return float(value) if value not in ('', 'M', 'T') else None


def reports(csv_text):
    found = {}
    for row in csv.DictReader(io.StringIO(csv_text)):
        if row['station'] != 'IAD':
            continue
        timestamp = datetime.fromisoformat(row['valid']).replace(tzinfo=timezone.utc)
        sec = int((timestamp - START).total_seconds())
        raw = row['metar']
        if sec > DURATION or 'KIAD' not in raw:
            continue
        weather = raw.split(' RMK')[0]
        setting = re.search(r'\bA(\d{4})\b', weather)
        gust = re.search(r'G(\d{2,3})KT\b', weather)
        found[sec] = dict(sec=sec, raw=raw, tempC=number(row['tmpc']), windKt=number(row['sknt']),
                          windDeg=number(row['drct']), visibilityMi=number(row['vsby']),
                          gustKt=int(gust[1]) if gust else None,
                          altimeterInHg=int(setting[1]) / 100 if setting else None,
                          clouds=[dict(cover=cover, baseFtAGL=int(level) * 100)
                                  for cover, level in re.findall(r'\b(FEW|SCT|BKN|OVC|VV)(\d{3})', weather)])
    prior = [sec for sec in found if sec < 0]
    active = sorted(sec for sec in found if sec >= 0)
    if not prior or not active:
        raise ValueError('Incomplete KIAD station archive')
    return [found[sec] for sec in [max(prior), *active]]


if __name__ == '__main__':
    request = Request(URL, headers={'User-Agent': 'OpenFlightPath historical airport replay'})
    with urlopen(request, timeout=90) as response:
        data = reports(response.read().decode('utf-8'))
    output = dict(station='KIAD', startUTC=START.isoformat().replace('+00:00', 'Z'), duration=DURATION,
                  source='Iowa Environmental Mesonet ASOS / METAR archive', sourceURL=URL, reports=data)
    OUTPUT.write_text(json.dumps(output, indent=2) + '\n')
    print(f'Wrote {len(data)} KIAD reports')
