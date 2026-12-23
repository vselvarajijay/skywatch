---
license: odbl
pretty_name: Skywatch-1 test data
viewer: false
tags:
  - aviation
  - ads-b
  - air-traffic
  - trajectory-forecasting
  - time-series
size_categories:
  - 1M<n<10M
---

<p align="center"><img src="https://huggingface.co/datasets/vselvarajijay/skywatch-1-data/resolve/main/assets/banner.png" alt="skywatch, research preview: an open JEPA world model of the airspace around airports" width="100%"></p>

# Skywatch-1 test data

Prepared inputs for [Skywatch-1](https://huggingface.co/vselvarajijay/skywatch-1), a self-supervised world model
of terminal airspace, at the three airports it was scored on and **never trained on**: Seattle (KSEA), Boston
(KBOS) and Honolulu (PHNL). Each region is a 60 nm circle below 18,000 ft, over the model's test month,
**14 Nov to 13 Dec 2026**. The airspace of all three was removed from every training region.

> **Research preview.** The model and this data can change without notice during the preview; pin a revision
> for reproducible results. Not for flight, air traffic control or any safety use.

Code to download, run and score the model: **[github.com/vselvarajijay/skywatch](https://github.com/vselvarajijay/skywatch)**.

```bash
pip install git+https://github.com/vselvarajijay/skywatch
python -c "from skywatch import hub; print(hub.download_data('sea', ['2026-12-01']))"
```

| Region | Days | Aircraft-windows | Landings | Takeoffs | Go-arounds | Size |
|---|---|---|---|---|---|---|
| `sea` Seattle | 30 | 468,244 | 16,527 | 16,581 | 44 | 1.14 GB |
| `bos` Boston | 30 | 553,403 | 16,316 | 16,375 | 34 | 1.35 GB |
| `hnl` Honolulu | 30 | 188,291 | 10,995 | 11,069 | 15 | 0.46 GB |

Counts include the 2-hour padding each day's shard carries from the days on either side.

## Layout

```
<region>/shards/<YYYY-MM-DD>/     one UTC day, readable on its own
  tokens.npy        [aircraft-windows, 90, 13] float16: each aircraft's 15-minute track at 10 s steps
  next_s.npy        [aircraft-windows, 90] uint8: seconds from each step to the next real report (255: none)
  tokens.parquet    one row per aircraft-window: window, hex, flight, type, category, airport, state, phase, steps, dist_nm
  windows.parquet   one row per 15-minute window (every 5 min): t0, usable, time of day/week, holiday,
                    METAR fields per airport, landings/takeoffs/runway flow, go-arounds, holdings, offset into tokens
  events.parquet    landings, takeoffs, go-arounds, touch-and-goes and holdings: kind, t, hex, flight, runway, ...
  shard.json        whether the day before and after were available for padding
raw/sea/            three days of raw ADS-B (2026-11-30 to 12-02) and the METARs around them, to try preprocessing
```

`tokens.npy` features, in order: `x_km`, `y_km` (east and north of the airport), `alt_kft` (sea level, pressure
altitude corrected with the altimeter setting), `gs_kt`, `sin_track`, `cos_track`, `vrate_kfpm`, `on_ground`,
`interpolated`, `valid`, `apt_e`, `apt_n` (compressed offset from the nearest airport), `agl_kft`. Every input
comes from inside the window or before it. `phase` and the event labels look at whole tracks, so they are
evaluation targets only, never model inputs.

The shards are exactly what `python -m skywatch.preprocess` builds from raw files. The repository's tests rebuild
Seattle 2026-12-01 from `raw/sea` and check it matches byte for byte.

## How it was made

- Positions from the [adsb.lol](https://adsb.lol) volunteer receiver archive; weather from the Iowa Environmental
  Mesonet METAR archive.
- Reports implying more than 650 kt or 8,000 ft/min are dropped. Tracks are split at gaps over 2 minutes;
  shorter gaps are interpolated. Ground vehicles, parked aircraft, TIS-B fragments and non-ICAO addresses are
  removed.
- Windows containing a minute with no reports at all are marked `usable = false` (receiver outage).

## Limitations

- Coverage depends on volunteer receivers: thinner at low altitude, on the ground and away from cities.
  Aircraft without ADS-B are missing.
- Surveillance only: no flight plans, clearances, schedules or radio.
- Not for operational air traffic control or flight safety decisions.

## License and attribution

This database is derived from adsb.lol data and is made available under the
[Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/), as the source requires:
if you publicly use a database adapted from it, attribute adsb.lol and share it under the same license.
Contains information from adsb.lol, which is made available under the ODbL 1.0. METAR observations courtesy of
the Iowa Environmental Mesonet, Iowa State University. ADS-B messages are broadcast publicly. The data keeps the
aircraft addresses and callsigns as published by the source. See `LICENSE-DATA.txt`.

---

<sub>This card is published from [`hub/dataset/README.md`](https://github.com/vselvarajijay/skywatch/blob/main/hub/dataset/README.md) on GitHub; edit it there.</sub>
