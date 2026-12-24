from workspace import cache_dir
from pathlib import Path
import csv
import json
import re
from datetime import datetime, timezone
from urllib.parse import urlencode

folder = cache_dir('weather')
start = datetime(2026,12,13,20,0,tzinfo=timezone.utc)
end = datetime(2026,12,13,23,0,tzinfo=timezone.utc)
source = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?" + urlencode({
    "network":"CA_ASOS", "year1":"2026","month1":"12","day1":"13","year2":"2026","month2":"12","day2":"14",
    "data":"all","tz":"Etc/UTC","format":"onlycomma","latlon":"yes","elev":"yes",
    "report_type":[3,4]
}, doseq=True)
region = {'Alameda','Contra Costa','Marin','Napa','San Francisco','San Mateo','Santa Clara','Solano','Sonoma'}
stations = { f['id']:f for f in json.loads((folder/'stations.json').read_text())['features'] if f['properties']['county'] in region }
rows = list(csv.DictReader((folder/'ca.csv').open()))
nws = {f['properties']['rawMessage'] for f in json.loads((folder/'nws-ksfo.json').read_text())['features']}

def number(v):
    if v in ('M',''): return None
    v=float(v)
    return int(v) if v.is_integer() else v

def convert(r):
    when = datetime.strptime(r['valid'], '%Y-%m-%d %H:%M').replace(tzinfo=timezone.utc)
    wind = re.search(r'\b(\d{3}|VRB)\d{2,3}(?:G\d{2,3})?KT\b', r['metar'])
    clouds = [{"cover":r["skyc"+str(i)], "baseFt":number(r["skyl"+str(i)])} for i in range(1,5) if r["skyc"+str(i)]!='M']
    return {
        'minute':int((when-start).total_seconds()/60), 'utc':when.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'temperatureF':number(r['tmpf']),'dewpointF':number(r['dwpf']),
        'windKt':number(r['sknt']),'windFromDeg':number(r['drct']),'windVariable': bool(wind and wind[1]=='VRB'),
        'gustKt':number(r['gust']),'visibilityMi':number(r['vsby']),'altimeterInHg':number(r['alti']),
        'clouds':clouds, 'weatherCodes':([] if r['wxcodes']=='M' else r['wxcodes'].split()), 'raw':r['metar'],
    }

series = {}
for code, f in stations.items():
    source_rows=sorted([r for r in rows if r['station']==code],key=lambda r:r['valid'])
    observations=[convert(r) for r in source_rows]
    before=[r for r in observations if r['minute']<0]
    during=[r for r in observations if 0<=r['minute']<=180]
    lon,lat = f['geometry']['coordinates']
    series[code]={'station':code,'icao':during[0]['raw'].split()[0],'lat':lat,'lon':lon,
                  'county':f['properties']['county'],'observations':before[-1:]+during}
assert all(r['raw'] in nws for r in series['SFO']['observations'] if r['minute']>=0)
data = {
    'source':'Iowa Environmental Mesonet ASOS/AWOS routine and special METAR archive',
    'sourceUrl':source,'metadataUrl':'https://mesonet.agron.iastate.edu/geojson/network/CA_ASOS.geojson',
    'startUtc':start.isoformat(),'endUtc':end.isoformat(),
    'note':'Latest pre-window report is included per station for the noon frame. Each observation carries its own issue time. Wind direction is the direction from which the wind blows. Cloud heights are feet above the station. Missing measurements are null.',
    'stations':series,
}
(folder/'weather.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
print(len(series),sum(len(x['observations']) for x in series.values()),sum(1 for x in series.values() for r in x['observations'] if r['minute']>=0))
print(series['SFO']['observations'][0])
