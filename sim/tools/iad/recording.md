# Dulles traffic and weather recording

The replay runs from 12:00 to 3:00 p.m. EST on December 13, 2026 (17:00–20:00 UTC). It uses the adsb.lol daily readsb production archive and the Iowa Environmental Mesonet archive of KIAD airport observations. Aircraft identification, position and coverage depend on what receivers recorded. [Daily traffic release](https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.13-planes-readsb-prod-0) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) · [IEM station archive](https://mesonet.agron.iastate.edu/request/download.phtml)

Airborne positions cover a 30-nautical-mile radius around IAD. Surface positions cover 2.2 nautical miles around the field reference point, including all four runways. Coordinates are WGS84 longitude and latitude. Airborne altitude is approximate indicated MSL in feet, derived from pressure altitude and the local METAR altimeter setting. A null altitude denotes an explicit ground report. Speed is in knots. Direction is the reported track aloft or heading on the ground. Missing speed and direction are retained as null.

The extractor samples up to once per ten seconds in flight and five seconds on the surface. It preserves new legs, surface transitions, recording gaps and discontinuities. Ninety seconds of bracketing fixes support interpolation at noon and 3 p.m. Explicitly stale fixes and geometric-only altitudes are excluded. Confirmed surface-vehicle categories C1 and C2 or database vehicle types identify airport vehicles. Unknown targets keep their own classification. The recording omits fixed obstacles. [readsb trace schema](https://github.com/wiedehopf/readsb/blob/dev/README-json.md)

The station weather contains the most recent preceding report and all regular and special reports through the end of the replay. Each report retains its raw METAR and decoded temperature, visibility, wind, gust, cloud layers and altimeter setting. Cloud bases are in feet above the field.

## Reproduce the files

Download the two tar parts from the linked daily release. Their SHA-256 digests are:

```text
af73f2a8ea18674e48c37edca341bfae34270e36c9cbdff418d022e029ad822e  v2026.12.13-planes-readsb-prod-0.tar.aa
b2c39f26ef8982be93ef8368e42b8fb3773ba2dd55846c43cdd5095a2404933b  v2026.12.13-planes-readsb-prod-0.tar.ab
```

Run these commands at the repository root. The output files are `data/build/iad-weather.json` and `data/build/iad-traffic.json.gz`. The scripts use Python's standard library and optionally use orjson to accelerate the daily trace scan.

```sh
python3 tools/iad/weather.py
cat /path/to/v2026.12.13-planes-readsb-prod-0.tar.aa /path/to/v2026.12.13-planes-readsb-prod-0.tar.ab | python3 tools/iad/traffic.py
```

## Regional terrain and geography

The map and cockpit share the same sampled height field, Census water mask and road centerlines. The regional DEM is a 901 × 848 grid derived from zoom-10 Mapzen Terrarium tiles. A 441 × 435 inset uses zoom-12 tiles around the airport. The pavement envelope around the recorded aprons, taxiways and runways uses the common 312-foot field elevation to align buildings, imagery and surface tracks. The terrain blends into the measured slopes outside the pavement. [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) · [Elevation data credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)

The geographic bounds extend from 78.55°W to 76.35°W and 38.14°N to 39.75°N. The land mask subtracts Census TIGER/Line area water from the regional extent, retaining water features larger than 28,000 square metres across 58 counties and county equivalents. Roads use the 2025 state primary and secondary centerlines. Road widths are illustrative. City labels use Census Gazetteer place coordinates. [Census TIGER/Line downloads](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html) · [Census Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html)

Regenerate the layers with Python, GDAL, NumPy and Pillow from the repository root after generating the airport layout.

```sh
python3 tools/iad/terrain.py
python3 tools/iad/geography.py
```
