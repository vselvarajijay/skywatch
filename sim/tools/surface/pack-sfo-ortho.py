from workspace import cache_dir
from pathlib import Path
from PIL import Image, ImageStat
from math import tan,radians,pi,log
import json,sys,os
root=cache_dir('surface');year=int(sys.argv[1])
f=root/('sfo-naip-2024.tif' if year==2024 else 'sfo-terminal-naip-2022.jpg')
im=Image.open(f).convert('RGB');print(im.size,ImageStat.Stat(im).mean)
test=im.resize((96,96));assert min(ImageStat.Stat(test).mean)>50,'dark frame'; assert not any(sum(pixel)<15 for pixel in test.getdata()), 'missing project data'
items=[f['id'] for f in json.loads((root/'ortho-catalog-2.json').read_bytes())['features'] if f['properties']['datetime'].startswith(str(year)+'-')]
bounds=[-122.397,37.608,-122.377,37.624]
mx=lambda x: radians(x)*6378137
my=lambda y:6378137*log(tan(pi/4+radians(y)/2))
credits='USDA National Agriculture Imagery Program (NAIP). Public domain.'
metadata={'source':'USDA NAIP','captureDate':('2024-05-20' if year==2024 else '2022-05-18'),'attribution':credits,'license':'Public domain','licenseUrl':'https://catalog.data.gov/dataset/national-agriculture-imagery-program-naip-imagery','catalog':'https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip' if year==2024 else 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer','sourceItems':items,'nativeResolutionMetres':.6,'projection':'EPSG:3857','bbox':bounds,'bbox3857':[mx(bounds[0]),my(bounds[1]),mx(bounds[2]),my(bounds[3])],'west':bounds[0],'south':bounds[1],'east':bounds[2],'north':bounds[3],'width':im.width,'height':im.height,'rowOrder':'north to south','bands':'RGB','application':'Historic, georeferenced roof texture clipped to mapped building footprints.'}
im.save(root/'sfo-terminal-ortho-next.webp', 'WEBP',quality=86,method=5);os.replace(root/'sfo-terminal-ortho-next.webp',root/'sfo-terminal-ortho.webp');(root/'sfo-terminal-ortho.json').write_text(json.dumps(metadata,indent=2)+'\n')
