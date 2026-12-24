# SFO fog replay traffic

The November 9, 2026 recording runs from 7:00 a.m. to 1:00 p.m. Pacific Standard Time (15:00–21:00 UTC). It contains received aircraft positions within 30 nautical miles of SFO and explicit surface reports within 2.2 nautical miles of SFO. Flight and vehicle coverage reflects the receivers reporting that morning. [adsb.lol November 9 daily release](https://github.com/adsblol/globe_history_2026/releases/tag/v2026.11.09-planes-readsb-prod-0) · [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/)

The recording uses the portable track and leg format described in the Dulles recording. Its clock and altimeter corrections use the November 9 UTC window and KSFO METAR observations. The two daily tar parts have these SHA-256 digests.

```text
76beafbe30e2e05766cb57b41b87d3b8eb59aca6ec0dd3a37a46f4dd787d987d  v2026.11.09-planes-readsb-prod-0.tar.aa
68cf603c5c61407d119095793bc08bc0618c9a06043ec18d26d6e587a2be265e  v2026.11.09-planes-readsb-prod-0.tar.ab
```

Generate the KSFO weather input first. Join the downloaded daily archive parts in order and stream the result into the extractor.

```sh
cat /path/to/v2026.11.09-planes-readsb-prod-0.tar.aa /path/to/v2026.11.09-planes-readsb-prod-0.tar.ab | python3 tools/iad/traffic.py --recording fog
```

The output is `data/build/fog-traffic.json.gz`. Each track retains the recorded transponder address, available registration, type, callsign history and emitter classification. Each point stores seconds since 7 a.m., longitude, latitude, approximate indicated MSL altitude in feet (null on the ground), groundspeed in knots and reported track or ground heading in degrees. Ninety seconds of bracketing observations support both endpoints. The extractor preserves breaks in coverage and samples every five seconds on the surface and ten seconds aloft where observations exist. [Portable recording preparation](../iad/recording.md)

## Clear-weather comparison

The June 23, 2025 recording also runs from 7 a.m. to 1 p.m. local time. Daylight saving time puts this session at 14:00–20:00 UTC. All seven KSFO reports used in the window, including the report at 6:56 a.m., gave 10 statute miles of visibility. They reported a few clouds at 600 ft and no fog or mist. The traffic extract contains 78,257 positions from 868 aircraft and 24 identified surface vehicles, including the 90-second interpolation padding. Weather and aircraft positions use the same bounding area, local clock convention, and observation fields as the November recording. [Station archive](https://mesonet.agron.iastate.edu/request/download.phtml?network=CA_ASOS) · [June 23 ADS-B archive, ODbL](https://github.com/adsblol/globe_history_2025/releases/tag/v2025.06.23-planes-readsb-prod-0)

```text
035888b03a35e8c5a7f78f20d7df16460f2aef632d60b9eb9741d7ba319b1b26  v2025.06.23-planes-readsb-prod-0.tar.aa
2cc365ed5a1e62d74a6a45ad5d3337f4636aa002c18883a74f17d5502dba1d8c  v2025.06.23-planes-readsb-prod-0.tar.ab
```

```sh
python3 tools/fog/weather.py --recording clear
cat /path/to/v2025.06.23-planes-readsb-prod-0.tar.aa /path/to/v2025.06.23-planes-readsb-prod-0.tar.ab | python3 tools/iad/traffic.py --recording clear
```

## Dense winter fog and its Wednesday reference

The second matched pair covers Wednesday, December 18, 2024, 7 a.m.–1 p.m. PST (15:00–21:00 UTC) and Wednesday, August 20, 2025, 7 a.m.–1 p.m. PDT (14:00–20:00 UTC). Holding the most recent KSFO report until the next gives 201 minutes below ¼ mile in the December recording, including the carry-in at 7 a.m. The November 2026 recording has 79 minutes below ¼ mile. The December station report at 7:56 a.m. gave a 600–1,000 ft range for runway 28R visual range. The lowest reported end of a 28R range in the November window was 1,000 ft. Both days reported the same lower category for prevailing visibility (`M1/4SM`). [December station reports](https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=SFO&data=metar&year1=2024&month1=12&day1=18&year2=2024&month2=12&day2=19&tz=Etc%2FUTC&format=onlycomma&report_type=3&report_type=4) · [December 18 ADS-B archive](https://github.com/adsblol/globe_history_2024/releases/tag/v2024.12.18-planes-readsb-prod-0)

All seven August KSFO reports used in the window gave 10 statute miles of visibility. The 10:56 a.m. report gave clear skies. The archived tracks on each side are drawn from that day's ADS-B observations using the same area and sampling rules as the November and June pair. [August station reports](https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=SFO&data=metar&year1=2025&month1=8&day1=20&year2=2025&month2=8&day2=21&tz=Etc%2FUTC&format=onlycomma&report_type=3&report_type=4) · [August 20 ADS-B archive](https://github.com/adsblol/globe_history_2025/releases/tag/v2025.08.20-planes-readsb-prod-0)

SHA-256 digests of the source tar parts used for these extracts are given below. The December release supplied asset sizes and the digests here were computed on download. The August release also publishes its digests.

```text
c7f07665dcf98d85d8456660fad6c7d10a3dd40ccf0bdd9b8804488d48f2e277  v2024.12.18-planes-readsb-prod-0.tar.aa
62f4b648d8df95637e76be5d0b356fcd2ba29e8f62289d4e1a9943b2607a8efd  v2024.12.18-planes-readsb-prod-0.tar.ab
574b22ce41f6e747be0789c59607ff2d90b1f20b8ab223a1b6d051f8bac7a19a  v2025.08.20-planes-readsb-prod-0.tar.aa
25ed26399f4bc2b1a186f2b69944f7a6a44cf3ea672a62e5de6d0da0c801d15b  v2025.08.20-planes-readsb-prod-0.tar.ab
```

```sh
python3 tools/fog/weather.py --recording dense
cat /path/to/v2024.12.18-planes-readsb-prod-0.tar.aa /path/to/v2024.12.18-planes-readsb-prod-0.tar.ab | python3 tools/iad/traffic.py --recording dense
python3 tools/fog/weather.py --recording clear-wed
cat /path/to/v2025.08.20-planes-readsb-prod-0.tar.aa /path/to/v2025.08.20-planes-readsb-prod-0.tar.ab | python3 tools/iad/traffic.py --recording clear-wed
```

### Cloud-top heights in the 3D view

Each fog recording includes 25 cloud-top grids, one for each original satellite scan. The source is the GOES-18 CONUS cloud-top height product (`ABI-L2-ACHAC`). The `HT` variable is geopotential height at cloud top in metres. The product has a nominal resolution of 10 km at nadir and derives its estimate from infrared measurements. A higher cloud can obscure a shallow fog layer beneath it. Each weather frame retains the exact source in `heightURL`. [NOAA product description](https://vlab.noaa.gov/web/towr-s/goes-cloud-top-height).

The preparation script accepts retrievals flagged good by the matching `DQF` pixel (0), projects the nearest native pixel onto 48 × 52 Web Mercator cells and rounds the height to the nearest metre MSL. The `topM` buffer contains little-endian unsigned 16-bit samples, west to east and north to south. The value 65535 marks missing data. The finer display sampling aligns the data with the map. On December 18 the 7:43 am scan has no valid height at SFO. The 7:58 am scan retrieves a cloud top above 2,500 metres there. Neither establishes the height of the fog at the runway. An observer's vertical visibility into fog (METAR `VV`) measures obscuration along the line of sight. [FAA explanation of vertical visibility](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap7_section_1.html).

The checked-in [SFO pilot reports](sfo-pilot-tops.csv) preserve the original time, aircraft type, reported location, bulletin identifier and message for each selected local cloud-top report. Cloud-top altitudes follow the normal pilot reporting convention of feet MSL. For the December recording, a 737 crew reported tops at 500 ft on final for the 28s at 8:45 am PST. A second crew reported tops at 650 ft on final for 28R at 9:38 am. These are point-in-time observations along the approaches. The airport reference coordinates supplied by the archive give only an approximate location. The fields `pilotTops` and `pilotSourceURL` in each heights file carry those reports and the source query. [IEM pilot report archive](https://mesonet.agron.iastate.edu/request/gis/pireps.php) · [December reports](https://mesonet.agron.iastate.edu/cgi-bin/request/gis/pireps.py?year1=2024&month1=12&day1=18&hour1=15&year2=2024&month2=12&day2=18&hour2=21&filter=1&degrees=0.5&lon=-122.38&lat=37.62&fmt=csv) · [FAA altitude conventions](https://www.faa.gov/air_traffic/publications/atpubs/aip_html/chap7_section_1.html).

The weather builder regenerates these files for both fog recordings. To rebuild just the heights from the source URLs in an existing weather manifest, run:

```sh
python3 tools/fog/heights.py --recording dense
python3 tools/fog/heights.py --recording fog
```
