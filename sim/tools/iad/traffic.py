"""Extract an IAD or SFO replay from its joined adsb.lol daily tar on stdin.

Run weather.py first, then cat the verified .tar.aa and .tar.ab parts in order
into this script. The source is a daily global recording in readsb trace format.
"""
import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import gzip
import json
import math
import re
import sys
import tarfile
from bisect import bisect_right
from collections import Counter
from pathlib import Path

try:
    from orjson import loads
except ImportError:
    from json import loads

ROOT = Path(__file__).resolve().parents[2]
RADIUS_NM = 30
SURFACE_NM = 2.2
PADDING = 90


@dataclass(frozen=True)
class Recording:
    key: str
    airport: str
    start: datetime
    duration: int
    lat: float
    lon: float
    longitudes: re.Pattern
    surface_nm: float = SURFACE_NM

    @property
    def tag(self):
        return self.start.strftime('v%Y.%m.%d-planes-readsb-prod-0')


RECORDINGS = {
    'iad': Recording('iad', 'KIAD', datetime(2026, 12, 13, 17, tzinfo=timezone.utc), 10800,
                     38.9445, -77.455803, re.compile(rb',\s*-7[678]\.')),
    'fog': Recording('fog', 'KSFO', datetime(2026, 11, 9, 15, tzinfo=timezone.utc), 21600,
                     37.618806, -122.375417, re.compile(rb',\s*-12[123]\.')),
    'clear': Recording('clear', 'KSFO', datetime(2025, 6, 23, 14, tzinfo=timezone.utc), 21600,
                       37.618806, -122.375417, re.compile(rb',\s*-12[123]\.')),
    'dense': Recording('dense', 'KSFO', datetime(2024, 12, 18, 15, tzinfo=timezone.utc), 21600,
                       37.618806, -122.375417, re.compile(rb',\s*-12[123]\.')),
    'clear-wed': Recording('clear-wed', 'KSFO', datetime(2025, 8, 20, 14, tzinfo=timezone.utc), 21600,
                           37.618806, -122.375417, re.compile(rb',\s*-12[123]\.')),
}


def distance_nm(lat, lon, ref_lat, ref_lon):
    return math.hypot((lat - ref_lat) * 60, (lon - ref_lon) * 60 * math.cos(math.radians((lat + ref_lat) / 2)))


def kind(obj, category, airborne):
    type_code = (obj.get('t') or '').upper()
    desc = (obj.get('desc') or '').upper()
    if category in {'C3', 'C4', 'C5', 'C6', 'C7'} or type_code in {'TWR', 'OBST'} or ('FIXED' in desc and 'TRANSPONDER' in desc):
        return None
    if category in {'C1', 'C2'} or type_code in {'GRND', 'GND', 'VEH', 'SERV'} or 'GROUND VEHICLE' in desc or 'SURFACE VEHICLE' in desc:
        return 'vehicle'
    aircraft_categories = {'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'B1', 'B2', 'B4', 'B6', 'B7'}
    if airborne or category in aircraft_categories or type_code not in {'', 'ZZZZ', 'UNKN', 'UNKNOWN', 'TEST'}:
        return 'aircraft'
    return 'unknown'


def track_record(obj, settings, report_seconds, region):
    trace = obj.get('trace')
    if not trace:
        return None
    offset = obj['timestamp'] - region.start.timestamp()
    if offset + trace[-1][0] < -PADDING or offset + trace[0][0] > region.duration + PADDING:
        return None
    callsigns, legs = [], []
    call = category = leg = None
    categories = Counter()
    has_airborne = False
    for sample in trace:
        sec = round(offset + sample[0], 1)
        if sec > region.duration + PADDING:
            break
        extra = sample[8]
        if extra is not None:
            call = (extra.get('flight') or '').strip() or None
            category = extra.get('category')
        if sec < -PADDING:
            continue
        lat, lon, altitude, speed, heading, flags = sample[1:7]
        ground = altitude == 'ground'
        if flags & 2:
            leg = None
        if flags & 1:
            continue
        if (not ground and (not isinstance(altitude, (int, float)) or flags & 8)
                or distance_nm(lat, lon, region.lat, region.lon) > (region.surface_nm if ground else RADIUS_NM)):
            leg = None
            continue
        if leg:
            last_sec, last_lon, last_lat, last_alt = leg[-1][:4]
            dt = sec - last_sec
            if dt <= 0:
                continue
            if (ground != (last_alt is None) or dt > (45 if ground else 90)
                    or distance_nm(lat, lon, last_lat, last_lon) > max(0.025, dt * (130 if ground else 1200) / 3600)):
                leg = None
            elif int(sec // (5 if ground else 10)) == int(last_sec // (5 if ground else 10)):
                continue
        if leg is None:
            leg = []
            legs.append(leg)
        if not ground:
            has_airborne = True
            # Convert the standard pressure datum to approximate local indicated
            # MSL altitude using the latest local METAR setting and the ISA relation.
            setting = settings[max(0, bisect_right(report_seconds, sec) - 1)]
            altitude = round(145366.45 + (altitude - 145366.45) * (29.92126 / setting) ** 0.190284)
        leg.append([sec, round(lon, 6), round(lat, 6), None if ground else altitude, speed, heading])
        if not callsigns or call != callsigns[-1][1]:
            callsigns.append([sec, call])
        if category:
            categories[category] += 1
    legs = [points for points in legs if points[0][0] <= region.duration and points[-1][0] >= 0]
    if not legs:
        return None
    category = categories.most_common(1)[0][0] if categories else None
    classification = kind(obj, category, has_airborne)
    if classification is None:
        return None
    if classification == 'vehicle':
        legs = [points for points in legs if points[0][3] is None]
        if not legs:
            return None
    return dict(id=obj['icao'], type=obj.get('t'), reg=obj.get('r'), kind=classification,
                category=category, callsigns=callsigns, legs=legs)


def extract(stream, region, weather_path):
    weather = json.loads(weather_path.read_bytes())
    wx = weather['reports'] if isinstance(weather, dict) else weather
    settings = [r for r in wx if r['altimeterInHg'] is not None]
    report_seconds = [r['sec'] for r in settings]
    pressures = [r['altimeterInHg'] for r in settings]
    if not pressures or report_seconds[0] > 0:
        raise ValueError(f'A preceding {region.airport} altimeter setting is required')
    tracks = []
    with tarfile.open(fileobj=stream, mode='r|', bufsize=1024 * 1024) as archive:
        for member in archive:
            if not member.isfile() or '/trace_full_' not in member.name:
                continue
            raw = gzip.decompress(archive.extractfile(member).read())
            if region.longitudes.search(raw):
                record = track_record(loads(raw), pressures, report_seconds, region)
                if record:
                    tracks.append(record)
    tracks.sort(key=lambda rec: rec['id'])
    if not tracks or len({rec['id'] for rec in tracks}) != len(tracks):
        raise ValueError('Incomplete or duplicate daily transponder records')
    return dict(startUTC=region.start.isoformat().replace('+00:00', 'Z'), duration=region.duration, center=[region.lon, region.lat],
                airborneRadiusNm=RADIUS_NM, surfaceRadiusNm=region.surface_nm, paddingSec=PADDING,
                source='adsb.lol historical readsb traces', sourceURL=f'https://github.com/adsblol/globe_history_{region.start.year}/releases/tag/{region.tag}', license='ODbL-1.0',
                altitudeBasis='Approximate indicated MSL from barometric reports and the observed local altimeter setting.',
                tracks=tracks)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--recording', choices=RECORDINGS, default='iad')
    parser.add_argument('--weather-file', type=Path, help='Decoded station report array or weather JSON')
    args = parser.parse_args()
    region = RECORDINGS[args.recording]
    output = ROOT/f'data/build/{region.key}-traffic.json.gz'
    traffic = extract(sys.stdin.buffer, region, args.weather_file or ROOT/f'data/build/{region.key}-weather.json')
    packed = json.dumps(traffic, separators=(',', ':'), ensure_ascii=True, allow_nan=False).encode()
    partial = output.with_suffix('.tmp')
    with partial.open('wb') as out, gzip.GzipFile(fileobj=out, filename='', mode='wb', mtime=0) as dest:
        dest.write(packed)
    partial.replace(output)
    print(output.name, Counter(r['kind'] for r in traffic['tracks']))
