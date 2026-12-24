"""Create a small offline lighting grid from the replay's GOES-18 image pairs."""
from workspace import cache_dir
from base64 import b64encode
from datetime import datetime, timezone
from pathlib import Path
import json

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

root = cache_dir('surface')
clouds = cache_dir('build') / 'clouds'
manifest = json.loads((clouds / 'manifest.json').read_text())
epoch = datetime(2026, 12, 13, 20, tzinfo=timezone.utc)
# This stored grid has ~3 km spacing at SFO. A ~3 km Gaussian radius
# avoids turning a satellite pixel into a sharply bounded city block.
width, height = 75, 80
x = (np.arange(width) + .5) * manifest['width'] / width - .5
y = (np.arange(height) + .5) * manifest['height'] / height - .5
xy = np.stack(np.meshgrid(y, x, indexing='ij'))
grids = []
for frame in manifest['frames']:
    if frame['goodCoveragePct'] != 100:
        raise ValueError('Grids with missing observations need a separate validity mask')
    # Read the lossless original composite, before any blur for the UI.
    # Nonzero alpha means valid ACM category 2 or 3. Its magnitude weights
    # cloud confidence and the fixed contrast stretch of co-acquired Band 2.
    with Image.open(clouds / frame['image']) as image:
        weight = np.asarray(image.getchannel('A'), dtype=np.float32) / 255
    cover = weight > 0
    channels = []
    for field in (cover, weight):
        smoothed = gaussian_filter(np.asarray(field, dtype=np.float32), sigma=8, mode='nearest')
        samples = map_coordinates(smoothed, xy, order=1, mode='nearest')
        channels.append(np.uint8(np.rint(samples * 255)))
    raw = np.stack(channels, axis=-1).tobytes()
    scan_end = datetime.fromisoformat(frame['scanEndUTC'])
    grids.append(dict(seconds=round((scan_end - epoch).total_seconds()), scanEndUTC=frame['scanEndUTC'],
                      maskURL=frame['maskURL'], visibleURL=frame['visibleURL'],
                      grid=b64encode(raw).decode('ascii')))

result = dict(
    epoch=epoch.isoformat(), width=width, height=height,
    bounds=[manifest[k] for k in ('west', 'south', 'east', 'north')],
    source='NOAA GOES-18 ABI CONUS Clear Sky Mask and 0.64 µm visible imagery',
    cloudDocumentation='https://www.ncei.noaa.gov/products/goes-terrestrial-weather-abi-glm',
    sunDocumentation='https://gml.noaa.gov/grad/solcalc/solareqns.PDF',
    method=('Each cell stores two bytes: the nearby fraction of pixels classified probably cloudy or cloudy, '
            'and a confidence- and visible-reflectance-weighted cloud index. Values use the original '
            'lossless replay cloud images before display styling. Reflectance contributes only inside the '
            'ABI cloud mask so bright urban surfaces do not imply cloud. Both products supplied good data '
            'across the region in all seven scans. Fields are smoothed with an 8-source-pixel Gaussian '
            '(~3 km standard deviation near SFO) and sampled at geographic cell centers on a Web Mercator grid. '
            'City light samples are interpolated spatially and between scan end times, holding the endpoint '
            'beyond the final observation. The mix of ambient and direct light and the shadow opacity are '
            'illustrative. Cloud height, street-level irradiance and individual cloud-shadow positions are unresolved. '
            'Geometric sun elevation and azimuth follow the NOAA fractional-year solar equations.'),
    frames=grids,
)
(root / 'city-light.json').write_text(json.dumps(result, separators=(',', ':')) + '\n')
print(f'{len(grids)} observations × {width} × {height} cells, two channels')
