# Recording preparation

These scripts produced the December 13, 2026 recording, its cartography and its downloadable data. The ordinary application build uses the committed inputs in `data/build/` and `bay-airspace-data.zip`. Use the stages below to investigate or regenerate individual inputs.

Run commands from the repository root. List the available stages with `python3 tools/prepare.py`. Each stage reads and writes its own section of `.cache/`. Set `FLIGHTPATH_CACHE` to use another directory. This example seeds missing prepared inputs from the recording and regenerates the city lighting from the seven archived satellite frames.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r tools/requirements.txt
python tools/prepare.py inputs/snapshot
python tools/prepare.py surface/prepare-city-light
```

Python 3.12 or later is recommended. Preparing the regional GIS inputs also uses GDAL, its matching Python bindings, and the `gdal_translate`, `gdalwarp` and `ogr2ogr` utilities. The terrain or placename downloads use `curl`. The city building conversion uses a Unix fork-based process pool. Data-source URLs, licenses, dates, assumptions and record schemas are included in the README and metadata inside the data ZIP.

## Aircraft and routes

The original adsb.lol releases are split, uncompressed tar archives holding individually compressed traces. The two daily releases are multi-gigabyte downloads. From a cache seeded with the airport geography, the air and surface recording can be recreated as follows.

```sh
python tools/prepare.py routes/fetch
cat .cache/routes/day13.* | python tools/prepare.py airdata/extract-original
cat .cache/routes/day13.* | python tools/prepare.py surface/extract
python tools/prepare.py build/pack_flights
python tools/prepare.py routes/extract
```

The downloader verifies the SHA-256 digest of each split against the GitHub release before publishing the file. The two extraction stages read the same complete day independently. The extractor records bracketing samples outside the three-hour window for interpolation. The regional packer writes `.cache/build/flights-full.json.gz`. The per-airport extractor writes `.cache/surface/tracks.json.gz`.

For global route matching, place the OurAirports `airports.csv` and `runways.csv` snapshots in both `.cache/routes/` and `.cache/route-source/`. Run `routes/build_routes` and `surface/build-follow-traces`. The supplementary episode source uses `route-source/fetch` then `route-source/prepare`. For the extended-track basemap, `geography/build` takes the Natural Earth GeoJSON files named in its source and the Natural Earth North America roads shapefile archive at `.cache/geography/roads-na.zip`. [adsb.lol archives](https://www.adsb.lol/docs/open-data/historical/) · [OurAirports](https://ourairports.com/data/) · [Natural Earth](https://www.naturalearthdata.com/)

## Weather and geography

| Component | Stages and source inputs |
| --- | --- |
| Station weather | `weather/fetch` downloads the IEM daily observations and restores the historical IEM station catalog and NWS SFO cross-check from `tools/weather/observations/`. Run `weather/format_weather` to produce `weather.json`. [IEM](https://mesonet.agron.iastate.edu/request/download.phtml) · [NWS SFO observations](https://api.weather.gov/stations/KSFO/observations) |
| Satellite frames | Run `archive/fetch_clouds`, `archive/make_satellite`, `build/clouds-make_clouds`, then `surface/prepare-city-light`. The downloader selects dated GOES-18 observations in the public NOAA archive. |
| Terrain and peaks | Run `weather/shade` for the shaded basemap and Mapzen Terrain Tiles cache. Then run `surface/make-relief` and `surface/get-peak-labels`. |
| Regional airport inventory | `geo/cities` retrieves GNIS labels. `geo/make_geo` consumes `.cache/geo/apt-csv.zip` from the Nov 26, 2026 FAA airport tables and GDAL GeoJSON exports `counties.json` and `roads.json` from Census 2024 1:500k counties and primary roads intersecting the regional bounds. It refines the nine Bay counties with the 2025 TIGER county and area-water files, cached in `.cache/geo/tiger-water/`. The seed stage includes the prepared regional map and airport inventory. |
| Airfield geometry | `surface/fetch-geometry` requests FAA layers and dated OpenStreetMap aeroway geometry. `surface/make-layout` builds the airfield paths. `surface/fetch-volumes` and `surface/prepare-buildings` supply airport buildings. Public services may change historic availability. |
| SFO structures | `surface/prepare-sfo-apron` retrieves its OSM input as needed. `surface/query-sfo-map-tiles` supplies tiles for `surface/prepare-sfo-masts`. `surface/prepare-sfo-tower` and `surface/prepare-sfo-landside` read OSM XML extracts at `.cache/surface/atc-map.osm` (west, south, east, north −122.389, 37.612, −122.380, 37.621) and `sfo-terminal-area.osm` (−122.396, 37.608, −122.377, 37.624). `surface/pack-sfo-ortho 2024` consumes the 2024 May 20 NAIP RGB Web Mercator crop `sfo-naip-2024.tif` and STAC metadata `ortho-catalog-2.json`. The shipped georeferencing is in `scenery/sfo-terminal-ortho.json` inside the ZIP. |
| Bridges | Run `surface/bay-bridge-prep` then `surface/finish-bay-geometry` for the Bay Bridge. `surface/golden-gate-source-prepare` consumes `.cache/surface/golden-gate-source/bridge.osm` (−122.486, 37.807, −122.471, 37.836). OSM version filters use the replay date. |
| City roads and buildings | `surface/prepare-city-roads` reads 2025 Census TIGER/Line ROADS ZIPs for the nine Bay Area counties under `.cache/surface/city-road-data/<three-digit-county-code>.zip`. `surface/city-map-build-cities` reads the November 18, 2026 Overture z14 buildings extract under `.cache/surface/city-map/bay.pmtiles`. Its metadata records the regional bounds. Generated detail tiles go in `.cache/surface/city-buildings/`. |
| Night lighting | `surface/prepare-night-radiance` fetches and crops the 2025 annual nighttime radiance composite using GDAL. |
| Urban detail | `surface/prepare-city-relief` fetches the central Bay terrain inset. `surface/prepare-city-building-parts` takes the original Overture PMTiles and the DataSF LiDAR footprint GeoJSON. `surface/prepare-sf-road-widths` matches SFMTA blockfaces to the archived centerlines. The three outputs in `data/build/` feed the standalone replay and the scenery export. |

For raw jobs that take separately supplied files, use the original vintages to match the shipped rendering. The source archive includes prepared geometry, weather imagery, attribution and observation tables. Raw global tar, GIS and satellite caches are acquired separately.

## Exporting a new snapshot

With the prepared components present, build the download in this order. The observation exporter also needs the unsimplified `.cache/airdata/aircraft-final.json` produced by the air extractor.

```sh
python tools/prepare.py export/build
python tools/prepare.py surface/append-surface-data
python tools/prepare.py surface/add-scenery-export
python tools/prepare.py surface/export-flight-routes
```

The result is `.cache/output/bay-airspace-data.zip`. To publish an updated snapshot, copy that ZIP to the repository root and synchronize `.cache/surface/city-buildings/` with the root `city-buildings/` directory. Copy the following five files to `data/build/` with their existing filenames.

| Cache section | Files |
| --- | --- |
| `build/` | `flights-full.json.gz` |
| `surface/` | `tracks.json.gz` |
| `geo/` | `geo.json` |
| `weather/` | `weather.json`, `terrain.webp` |

Run `python src/prepare_imagery.py` after imagery changes, then `python src/build.py` to regenerate the replay.

## Dulles and SFO fog recordings

The [Dulles recording guide](iad/recording.md) and [November SFO traffic guide](fog/traffic.md) document the two local traffic extracts. To regenerate the November satellite imagery and station reports, run `python3 tools/fog/weather.py` in an environment with NumPy, Pillow, pyproj and h5py, then rebuild the replay. Each rendered frame retains links to the NOAA files used to make it.

Run `python3 tools/fog/motion.py` to regenerate the motion estimates from the checked-in satellite images using NumPy and Pillow. It matches cloud-opacity patterns in both directions between adjacent scans. Patches with weak texture or an inconsistent return match receive zero displacement. The replay uses these estimates to animate the cloud layer between observations.
