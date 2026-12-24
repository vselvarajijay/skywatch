"""Prepare georeferenced aerial context for the Dulles airfield and terminal apron."""
import io
import json
import math
import subprocess
from pathlib import Path
from urllib.parse import urlencode

from PIL import Image, ImageEnhance, ImageOps

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'data' / 'build'
SERVICE = 'https://logis.loudoun.gov/image/rest/services/Aerial/COLOR_2025/ImageServer'
EARTH = 6378137


def merc(lon, lat):
    return EARTH * math.radians(lon), EARTH * math.asinh(math.tan(math.radians(lat)))


def prepare(name, bounds, width):
    west, south = merc(*bounds[:2])
    east, north = merc(*bounds[2:])
    height = round(width * (north - south) / (east - west))
    query = urlencode(dict(bbox=','.join(map(str, (west, south, east, north))), bboxSR=3857,
                           imageSR=3857, size=f'{width},{height}', adjustAspectRatio='false',
                           format='jpg', bandIds='0,1,2', f='image'))
    image_bytes = subprocess.check_output(['curl', '--fail', '--silent', '--show-error', '--retry', '2',
                                           '--max-time', '90', SERVICE + '/exportImage?' + query])
    original = Image.open(io.BytesIO(image_bytes)).convert('RGB')
    if original.size != (width, height):
        raise ValueError(f'Unexpected image size for {name}: {original.size}')
    # Keep tarmac and foliage visible beneath the higher-contrast replay marks.
    gray = ImageOps.grayscale(original)
    tonal = ImageOps.colorize(gray, '#121c20', '#687572')
    image = Image.blend(tonal, ImageEnhance.Brightness(original).enhance(.45), .20)
    file = 'iad-' + name + '.webp'
    image.save(OUTPUT / file, 'WEBP', quality=85)
    return dict(file=file, bounds=bounds)


if __name__ == '__main__':
    scenes = [prepare('airfield', [-77.501, 38.918, -77.425, 38.982], 1780),
              prepare('apron', [-77.472, 38.934, -77.435, 38.959], 1800)]
    (OUTPUT / 'iad-imagery.json').write_text(json.dumps(scenes, separators=(',', ':')) + '\n')
