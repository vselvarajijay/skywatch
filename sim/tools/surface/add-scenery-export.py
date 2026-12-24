from workspace import TOOLS,cache_dir
import os,tempfile,json,gzip
from pathlib import Path
from zipfile import ZIP_STORED,ZIP_DEFLATED,ZipFile
from collections import Counter
base=cache_dir('surface')
dest=cache_dir('output') / 'bay-airspace-data.zip'
files=('buildings.json.gz','relief.json.gz','peaks.json','sfo-tower.json','sfo-masts.json','sfo-apron.json','sfo-landside.json','sfo-terminal-ortho.webp','sfo-terminal-ortho.json','city-light.json','city-roads.json.gz','city-roads-meta.json','city-buildings.json','night-radiance.json','night-radiance-2025.tif','golden-gate.json','bay-bridge.json')
tile_files=sorted((base/'city-buildings').glob('*.js'))
assert len(tile_files)==len(__import__('json').loads((base/'city-buildings.json').read_text())['tiles'])
buildings=json.loads(gzip.decompress((base/files[0]).read_bytes()))
all_buildings=[b for items in buildings['airports'].values() for b in items]
methods=Counter(b['method'] for b in all_buildings)
heading='## 3D scenery'
notes=f"""
{heading}

The 3D replay embeds the same data included in the scenery folder. Display continuity preserves the raw recorded legs. The map can bridge stopped reports from the same airport and transponder up to 100 seconds apart if their fixes are within 15 m and speeds are at most 0.5 kt. Nearby same-ID ground and airborne reports can be linked across a runway transition up to 14 seconds apart. Unresolved positions freeze and fade for up to 10 seconds with a dashed ring. At a verified runway handoff, drawn height is anchored to airport elevation for 12 s and blended to reported altitude by 150 s. The inspector retains the reported pressure altitude.

- relief.json.gz contains a north-up Web Mercator grid sampled from Mapzen Terrain Tiles. The cells store integer elevations in metres above sea level. West and east are longitude. northMerc and southMerc are Mercator northings in degrees. The elevations field is base64-encoded signed little-endian 16-bit differences. Reset the accumulated height to zero at the start of every row, then add each signed difference. Sample locations include the bounds. Surface terrain uses bilinear interpolation, and only positive relief is shown. Data and attribution: https://registry.opendata.aws/terrain-tiles/ and https://github.com/tilezen/joerd/blob/master/docs/attribution.md
- buildings.json.gz contains {len(all_buildings)} mapped footprints at {len(buildings['airports'])} airports. Rings are longitude/latitude, exterior first. Base and height are metres above the airfield. Heights for {methods['tag']} polygons come from OpenStreetMap height tags, {methods['levels']} from building levels, and {methods['typical']} use assumed heights by type (12 m for terminals, 9 m for hangars and 7 m for other airport buildings). See the method and source fields on each record. The airport surface uses the FAA field elevation in airports.csv. Footprints are from FAA Aeronautical Information Services airport diagrams and © OpenStreetMap contributors, ODbL 1.0, snapshot for 13 December 2026. https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/AM_Building/FeatureServer/0 and https://www.openstreetmap.org/copyright
- peaks.json contains the USGS Geographic Names Information System names and coordinates of selected Bay Area landmarks. The map locates each label on the sampled terrain surface. Source: https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/5
- sfo-tower.json contains the mapped control cab and shaft outlines in local metres. Overall height (221 ft) and the 147 ft glass ribbon are documented by SFO. Exterior paneling, glazing and roof aerials are visual approximations. https://www.flysfo.com/fil/node/15364
- sfo-masts.json contains six OpenStreetMap communications mast features inside the airport boundary. Map conditions identify their exterior feature type. The renderer uses a schematic 12 m height where the source has no height.
- sfo-apron.json contains passenger gate references, boarding bridge outlines generated along mapped centerlines, stand lead-in lines and parking positions. Boarding bridge cross sections are illustrative.
- sfo-terminal-ortho.webp and its companion JSON are a georeferenced USDA NAIP orthophoto captured May 20, 2024. The replay applies a grayscale treatment only to terminal and garage roofs. Building outlines use the later airfield map. Source and image bounds are in the JSON.
- sfo-landside.json contains mapped terminal roads, AirTrain track alignment and parking structures. Garage heights use tagged heights or 3 m per mapped level. Public-map geometry is credited to © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
"""
build_data=TOOLS.parent/'data'/'build'
urban_names=('city-relief.json.gz','city-building-parts.json.gz','sf-road-widths.json')
urban={name:(build_data/name).read_bytes() for name in urban_names}
geo=json.loads((build_data/'geo.json').read_bytes())
bay_counties=('Alameda','Contra Costa','Marin','Napa','San Francisco','San Mateo','Santa Clara','Solano','Sonoma')
by_county={county:[] for county in bay_counties}
for name,polygon in zip(geo['landCounties'],geo['land']):
 if name in by_county: by_county[name].append(polygon)
shoreline={'type':'FeatureCollection','features':[
 {'type':'Feature','properties':{'county':name},'geometry':{'type':'MultiPolygon','coordinates':shapes}}
 for name,shapes in by_county.items()]}
urban['bay-shorelines.geojson.gz']=gzip.compress(json.dumps(shoreline,separators=(',',':')).encode(),mtime=0)
city_heading='### City geography'
city_notes=(TOOLS.parent/'data'/'README.md').read_text().split(city_heading,1)[1].split('\n## ',1)[0]
notes=notes.rstrip()+'\n\n'+city_heading+city_notes.rstrip()+'\n'
notes += """
- golden-gate.json and bay-bridge.json contain public-map geometry and dimension references for both bridge models. The display uses representative lighting, including a static interpretation of The Bay Lights on the west crossing. Source URLs and geometric assumptions accompany the bridge records. https://www.goldengate.org/bridge/history-research/bridge-features/color-art-deco-styling/ and https://illuminate.org/projects/thebaylights/
- city-roads.json.gz and city-roads-meta.json contain 142,713 public-domain 2025 U.S. Census TIGER/Line street and highway features in the nine Bay Area counties. Class, grid, coordinate system and geometry encoding appear in the metadata. https://www2.census.gov/geo/tiger/TIGER2025/ROADS/
- night-radiance-2025.tif is a georeferenced subset of the 2025 average masked VIIRS DNB annual nighttime radiance in nW/cm²/sr. night-radiance.json supplies the display grid, coordinate transform and license. This product was made utilizing VIIRS Nighttime Lights (VNL V2.2) data produced by the Earth Observation Group, Payne Institute for Public Policy, Colorado School of Mines. CC BY 4.0. https://eogdata.mines.edu/products/vnl/
- city-light.json contains seven gridded cloud-cover and visible-reflectance samples derived from GOES-18. Source mask and image URLs, scan timestamps, bounds and encoding accompany the data. The map interpolates the observations and computes sun position for the replay location and time. Direct light, ambient fill and shadow contrast are artistically scaled to the dark basemap. https://www.ncei.noaa.gov/products/goes-terrestrial-weather-abi-glm and https://gml.noaa.gov/grad/solcalc/solareqns.PDF
- city-buildings.json holds the index and overview of the November 18, 2026 Overture Maps buildings extract. Location-specific detailed footprints are in city-buildings/. To use these tiles with a local copy of the replay, place city-buildings/ next to index.html. Each JavaScript file wraps a base64-encoded gzip building tile for loading over local HTTP or directly from disk. The index records source, coverage, total features and height estimation methods. Data © Overture Maps Foundation, © OpenStreetMap contributors and other suppliers, available under ODbL 1.0. https://docs.overturemaps.org/attribution/ and https://docs.overturemaps.org/guides/buildings/
"""
fd,temp=tempfile.mkstemp(dir=dest.parent,suffix='.zip'); os.close(fd)
try:
 with ZipFile(dest) as old, ZipFile(temp,'w',ZIP_DEFLATED,compresslevel=6) as out:
  for member in old.infolist():
   if member.filename.startswith('scenery/'):continue
   contents=old.read(member)
   if member.filename=='README.md':
    prefix,_,previous=contents.decode().partition(heading)
    _,separator,later=previous.partition('\n## ')
    contents=(prefix.rstrip()+'\n'+notes+separator+later).encode()
   out.writestr(member,contents)
  for name in files:
   out.writestr('scenery/'+name,(base/name).read_bytes(),compress_type=ZIP_STORED if name.endswith('gz') else ZIP_DEFLATED)
  for name,contents in urban.items():
   out.writestr('scenery/'+name,contents,compress_type=ZIP_STORED if name.endswith('gz') else ZIP_DEFLATED)
  for path in tile_files:
   out.write(path,'scenery/city-buildings/'+path.name)
 with ZipFile(temp) as z:
  assert z.testzip() is None
  assert len(z.namelist())==len(set(z.namelist()))
  for name in files:assert z.read('scenery/'+name)==(base/name).read_bytes()
 os.chmod(temp,0o644); os.replace(temp,dest)
finally:
 Path(temp).unlink(missing_ok=True)
print('Scenery export checked.',dest.stat().st_size,'bytes')
