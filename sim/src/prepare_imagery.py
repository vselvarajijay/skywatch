"""Recreate the display WebPs from the archived cloud observations and SFO imagery.

Optional tool. Requires Pillow with WebP support. The generated images are
included under data/build/display for the standard-library HTML build.
"""

import io
import json
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageFilter, ImageOps


ROOT = Path(__file__).resolve().parents[1]
DISPLAY = ROOT / 'data' / 'build' / 'display'


def main():
    DISPLAY.mkdir(parents=True, exist_ok=True)
    with ZipFile(ROOT / 'bay-airspace-data.zip') as archive:
        manifest = json.loads(archive.read('clouds/manifest.json'))
        for frame in manifest['frames']:
            image = frame['image']
            with Image.open(io.BytesIO(archive.read('clouds/' + image))) as original:
                alpha = original.getchannel('A').filter(ImageFilter.GaussianBlur(4))
                cloud = Image.new('RGBA', original.size, (238, 238, 238, 255))
                cloud.putalpha(alpha)
                cloud.save(DISPLAY / image, 'WEBP', lossless=True, method=4)

        with Image.open(io.BytesIO(archive.read('scenery/sfo-terminal-ortho.webp'))) as source:
            gray = ImageOps.autocontrast(ImageOps.grayscale(source), cutoff=1)
            dusk = ImageOps.colorize(gray, '#252c2e', '#a6aaac')
            dusk.save(DISPLAY / 'sfo-roof.webp', 'WEBP', quality=80, method=5)


if __name__ == '__main__':
    main()
