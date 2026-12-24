"""Build the replay page from its source, tiles and data bundle.

    python3 src/build.py           # engine.html: what Skywatch Sim (index.html) draws with
    python3 src/build.py --full    # openflightpath.html: the original replay, with its own controls and every recording
"""

import argparse
import base64
import csv
import gzip
import io
import json
from pathlib import Path
import re
import tempfile
from zipfile import ZipFile


SRC = Path(__file__).resolve().parent
ROOT = SRC.parent
DATA = ROOT / 'data' / 'build'
BUNDLE = ROOT / 'bay-airspace-data.zip'
STYLE_FILES = (
    'atlas.css', 'weather.css', 'deck-instruments.css', 'telemetry.css',
    'traffic-search.css', 'city.css', 'flight-detail.css', 'flight-view.css', 'aircraft-inspect.css',
    'replay-controls-design.css', 'inspector-design.css', 'iad.css', 'fog.css', 'fog-compare.css', 'shadcn-utilities.css', 'shadcn-theme.css', 'promo-camera.css',
)
SURFACE_NOTE = (
    'Surface trails use recorded legs. For gaps up to 100 seconds, a parked target '
    'stays visible if the same transponder reports near-zero speed at both ends and '
    'its positions differ by no more than 15 metres. Nearby airborne and ground '
    'reports from the same aircraft can link across runway transitions of up to 14 '
    'seconds. Other gaps show the last position with a dashed outline fading for up '
    'to 10 seconds. Select a target to see its report status. Coverage varies by airport.'
)


def as_base64(raw):
    return base64.b64encode(raw).decode('ascii')


def webp_url(path):
    return 'data:image/webp;base64,' + as_base64(path.read_bytes())


def compressed_json(path):
    compact = json.dumps(json.loads(path.read_bytes()), separators=(',', ':'), ensure_ascii=False)
    buffer = io.BytesIO()
    # Fix the gzip header, including its OS byte, across Python versions.
    with gzip.GzipFile(fileobj=buffer, mode='wb', compresslevel=9, mtime=0) as stream:
        stream.write(compact.encode('utf-8'))
    return as_base64(buffer.getvalue())


def replay_payload(bundle, full):
    def document(name):
        return json.loads(bundle.read(name))

    def encoded(name):
        return as_base64(bundle.read(name))

    frames = []
    for scene in document('clouds/manifest.json')['frames']:
        frames.append({
            'offset': scene['offset'],
            'endPST': scene['endPST'],
            'img': webp_url(DATA / 'display' / scene['image']),
        })

    inventory = csv.DictReader(io.StringIO(bundle.read('airports.csv').decode('utf-8')))
    elevations = {
        field['faa_id']: float(field['elevation_ft_msl'])
        for field in inventory if field['elevation_ft_msl']
    }

    data = {
        'aircraftRegistry': json.loads((DATA / 'aircraft-registry.json').read_bytes()),
        'flights': as_base64((DATA / 'flights-full.json.gz').read_bytes()),
        'compact': False,
        'geo': compressed_json(DATA / 'geo.json'),
        'weather': compressed_json(DATA / 'weather.json'),
        'terrain': webp_url(DATA / 'terrain.webp'),
        'clouds': frames,
        'followGeography': document('routes/follow-geography.json'),
        'routeHistory': document('routes/route-history.json'),
        'flightRoutes': document('routes/flight-routes.json'),
        'goldenGate': document('scenery/golden-gate.json'),
        'bayBridge': document('scenery/bay-bridge.json'),
        'nightRadiance': document('scenery/night-radiance.json'),
        'cityBuildings': document('scenery/city-buildings.json'),
        'cityBuildingParts': as_base64((DATA / 'city-building-parts.json.gz').read_bytes()),
        'sfRoadWidths': json.loads((DATA / 'sf-road-widths.json').read_bytes()),
        'cityLight': document('scenery/city-light.json'),
        'sfoTower': document('scenery/sfo-tower.json'),
        'sfoMasts': document('scenery/sfo-masts.json'),
        'sfoApron': document('scenery/sfo-apron.json'),
        'sfoLandside': document('scenery/sfo-landside.json'),
        'sfoRoof': {**document('scenery/sfo-terminal-ortho.json'),
                    'image': webp_url(DATA / 'display' / 'sfo-roof.webp')},
        'followTraces': encoded('routes/follow-traces.json.gz'),
        'cityRoads': encoded('scenery/city-roads.json.gz'),
        'fieldElevations': elevations,
        'relief': encoded('scenery/relief.json.gz'),
        'reliefDetail': as_base64((DATA / 'city-relief.json.gz').read_bytes()),
        'buildings': encoded('scenery/buildings.json.gz'),
        'peaks': document('scenery/peaks.json'),
        'ground': as_base64((DATA / 'tracks.json.gz').read_bytes()),
        'layouts': encoded('surface/layouts.json.gz'),
        'surfaceNote': SURFACE_NOTE,
    }
    if not full:
        # The Bay recording alone: the Dulles and fog recordings are over a third of the page.
        data['sim'] = True
        return json.dumps(data, separators=(',', ':')).replace('<', r'\u003c')
    data['iad'] = {
        'geography': as_base64((DATA / 'iad-geography.json.gz').read_bytes()),
        'roads': as_base64((DATA / 'iad-roads.json.gz').read_bytes()),
        'terrain': webp_url(DATA / 'iad-hillshade.webp'),
        'relief': as_base64((DATA / 'iad-relief.json.gz').read_bytes()),
        'reliefDetail': as_base64((DATA / 'iad-relief-detail.json.gz').read_bytes()),
        'layout': compressed_json(DATA / 'iad-layout.json'),
        'traffic': as_base64((DATA / 'iad-traffic.json.gz').read_bytes()),
        'weather': json.loads((DATA / 'iad-weather.json').read_bytes()),
        'imagery': [{'bounds': layer['bounds'], 'img': webp_url(DATA / layer['file'])}
                    for layer in json.loads((DATA / 'iad-imagery.json').read_bytes())],
    }
    for name, date in [('fog', '2026.11.09'), ('clear', '2025.06.23'),
                       ('dense', '2024.12.18'), ('clear-wed', '2025.08.20')]:
        weather = json.loads((DATA / f'{name}-weather.json').read_bytes())
        for frame in weather['frames']:
            frame['img'] = webp_url(DATA / frame['file'])
        data[name] = {
            'weather': weather,
            'motion': json.loads((DATA / f'{name}-motion.json').read_bytes()),
            'traffic': as_base64((DATA / f'{name}-traffic.json.gz').read_bytes()),
            'trafficSource': f'https://github.com/adsblol/globe_history_{date[:4]}/releases/tag/v{date}-planes-readsb-prod-0',
        }
        if name in ('fog', 'dense'):
            data[name]['heights'] = json.loads((DATA / f'{name}-heights.json').read_bytes())
    # HTML's script end-tag parser also runs on application/json script elements.
    return json.dumps(data, separators=(',', ':')).replace('<', r'\u003c')


def render(full=False):
    def include(match):
        return (SRC / match[1]).read_text(encoding='utf-8')

    script = re.sub(r'/\* @include ([\w-]+\.js) \*/', include,
                    (SRC / 'replay.js').read_text(encoding='utf-8'))
    script = script.replace('{{flight_terrain_wasm}}',
                            as_base64((ROOT / 'native' / 'flight-terrain.wasm').read_bytes()))
    font = as_base64((SRC / 'Geist.woff2').read_bytes())
    font_face = ('@font-face{font-family:Geist;src:url(data:font/woff2;base64,' + font
                 + ") format('woff2');font-weight:400 750;font-style:normal;font-display:swap}")
    css = '\n'.join([font_face, *((SRC / f).read_text(encoding='utf-8') for f in STYLE_FILES)])

    with ZipFile(BUNDLE) as bundle:
        payload = replay_payload(bundle, full)
    replay = (SRC / 'replay.fragment.html').read_text(encoding='utf-8')
    controls = json.loads((SRC / 'shadcn-controls.json').read_text(encoding='utf-8'))
    replay = re.sub(r'{{ui_(\w+)}}', lambda match: controls[match[1]], replay)
    replay = replay.replace('{{javascript}}', script).replace('{{payload}}', payload)
    page = (SRC / 'page.html').read_text(encoding='utf-8')
    return (page.replace('{{stylesheet}}', css)
            .replace('{{favicon}}', as_base64((SRC / 'favicon.svg').read_bytes()))
            .replace('{{font_license}}', (SRC / 'Geist-license.txt').read_text(encoding='utf-8'))
            .replace('{{component_licenses}}', (ROOT / 'tools/ui/NOTICES.txt').read_text(encoding='utf-8'))
            .replace('{{replay}}', replay))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--full', action='store_true', help='build the original replay instead')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    output = args.output or ROOT / ('openflightpath.html' if args.full else 'engine.html')
    page = render(args.full)
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as handle:
        temp = Path(handle.name)
    try:
        temp.write_bytes(page.encode('utf-8'))
        temp.chmod(0o644)
        temp.replace(output)
    finally:
        temp.unlink(missing_ok=True)
    print(f'Built {output} ({output.stat().st_size:,} bytes)')


if __name__ == '__main__':
    main()
