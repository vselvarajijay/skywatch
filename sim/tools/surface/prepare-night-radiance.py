"""Build the Bay display raster from a range-readable mirror of EOG's annual data."""
from workspace import cache_dir
from base64 import b64encode
import hashlib
import json
import math
from pathlib import Path
import subprocess
import numpy as np
from PIL import Image

root = cache_dir('surface')
source_url = 'https://data-geo.baobabtech.app/vnl/v22/2025/average_masked.tif'
crop = root / 'night-vnl2025-source.tif'
if not crop.exists():
    subprocess.run(['gdal_translate', '--config', 'GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR', '-q',
                    '-projwin', '-124.22', '39.52', '-120.48', '36.28', '/vsicurl/' + source_url, str(crop)], check=True)
west, south, east, north = -124.2, 36.3, -120.5, 39.5
width, height = 896, 984
radiance = root / 'night-radiance-2025.tif'
subprocess.run(['gdalwarp', '-q', '-overwrite', '-t_srs', 'EPSG:3857', '-te_srs', 'EPSG:4326', '-te',
                *map(str, (west,south,east,north)), '-ts', str(width), str(height), '-r', 'bilinear',
                '-co', 'COMPRESS=DEFLATE', '-co', 'PREDICTOR=3', str(crop), str(radiance)], check=True)
with Image.open(radiance) as image:
    values = np.asarray(image, dtype=np.float64)
assert values.shape == (height,width) and np.isfinite(values).all()
cutoff, upper, scale = .8, 175., 6.
tone = np.log1p(np.maximum(values-cutoff,0)/scale) / math.log1p((upper-cutoff)/scale)
grid = np.uint8(np.rint(255*np.minimum(tone,1)))
meta = dict(
    title='Bay Area nighttime radiance', product='VIIRS annual nighttime lights VNL v2.2, average_masked',
    year=2025, start='2025-01-01', end='2025-12-31', satellite='Suomi NPP VIIRS Day/Night Band',
    publisher='Earth Observation Group, Payne Institute for Public Policy, Colorado School of Mines',
    notice='This product was made utilizing VIIRS Nighttime Lights (VNL V2.2) data produced by the Earth Observation Group, Payne Institute for Public Policy, Colorado School of Mines.',
    source='https://eogdata.mines.edu/products/vnl/', paper='https://doi.org/10.3390/rs13050922',
    original='https://eogdata.mines.edu/nighttime_light/annual/v22/2025/VNL_npp_2025_global_vcmslcfg_v2_c202604011200.average_masked.dat.tif.gz',
    mirror=source_url, mirrorDocumentation='https://data-geo.baobabtech.app/vnl',
    mirrorManifest='https://data-geo.baobabtech.app/vnl/v22/manifest.json',
    globalMirrorSHA256='ad443749fe7b6ab851be9800c010c5bb14a5f0c75836b4472c26833aeaaf5fff',
    originalGzipSHA256='55cdc85dab51a26b2806071c2efee49314d1d8bb235581df2b0a03574c95e3ab',
    license='CC BY 4.0', licenseUrl='https://creativecommons.org/licenses/by/4.0/',
    nativeCellArcseconds=15, units='nW/cm²/sr', width=width, height=height, bounds=[west,south,east,north],
    rowProjection='EPSG:3857', boundsCRS='EPSG:4326', grid='NW corner, pixel-center samples on a Web Mercator grid. Bounds give the outer west, south, east and north edges in degrees.',
    method='The annual cloud-free average masked radiance was cropped and bilinearly reprojected to the replay extent. Display values are logarithmically stretched. The radiance product has no lamp colors, individual building exposure or streetlight positions.',
    displayEncoding='8-bit unsigned, row-major, base64. byte=round(255*clip(log1p(max(0,R-0.8)/6)/log1p((175-0.8)/6),0,1)), with R in nW/cm²/sr.',
    rasterFile=radiance.name,
    values=b64encode(grid.tobytes()).decode('ascii'))
(root/'night-radiance.json').write_text(json.dumps(meta,ensure_ascii=False,separators=(',',':')))
print(width,height,'observed max',round(values.max(),2),'lit fraction',round((grid>0).mean(),3))
