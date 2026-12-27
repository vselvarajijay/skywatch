<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
    <img alt="skywatch, research preview: an open JEPA world model of the airspace around airports" src="docs/assets/banner-light.png" width="100%">
  </picture>
</p>

<p align="center">
  <a href="#research-preview"><img src="docs/assets/badge-status.svg" alt="status: research preview" height="28"></a>
  <a href="#research-preview"><img src="docs/assets/badge-use.svg" alt="use: not for flight operations" height="28"></a>
  <a href="https://github.com/vselvarajijay/skywatch/issues/new/choose"><img src="docs/assets/badge-feedback.svg" alt="feedback: wanted" height="28"></a>
</p>

<p align="center">
  <a href="https://vselvarajijay.github.io/skywatch/">How it was built</a> ·
  <a href="https://vselvarajijay.github.io/skywatch/sim/">Skywatch Sim</a> ·
  <a href="https://huggingface.co/vselvarajijay/skywatch-1">Model</a> ·
  <a href="https://huggingface.co/datasets/vselvarajijay/skywatch-1-data">Test data</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#results">Results</a> ·
  <a href="#research-preview">Research preview</a>
</p>

Skywatch-1 is a self-supervised model of terminal airspace. It reads 15-minute windows of every aircraft within
60 nm of an airport, plus the latest weather, and learns by predicting the *embedding* of what comes next (a
JEPA) rather than raw positions. From the last two hours of traffic it gives:

- an embedding of the whole airspace, every 15 minutes, and its prediction of the next hour;
- an embedding for each aircraft, after it has attended to all the other traffic and the weather;
- each aircraft's position, speed, track and climb 1, 2, 5, 10 and 15 minutes ahead, with a spread and the
  chance it will still be airborne in the area, on the ground, gone, or out of coverage.

The model has no airport names, runway layouts or procedures among its inputs, so it can be run at airports it
has never seen. This repository has the code to download it, run it and score it on three such airports.
For training details, see the [model card](https://huggingface.co/vselvarajijay/skywatch-1).

> **Research preview.** Skywatch-1 is early and not finished. Weights, results and interfaces can change
> without notice. It is not for flight, air traffic control or any safety use. [What that means](#research-preview).

## Quickstart

Python 3.10 or later. A GPU is optional; everything here runs on a laptop CPU.

```bash
git clone https://github.com/vselvarajijay/skywatch
cd skywatch
pip install -e ".[plot]"
python examples/quickstart.py
```

The first run downloads the weights (189 MB) and one day of Seattle traffic (35 MB) from the Hugging Face Hub
into its cache. The rest takes a few seconds:

```
85 samples on 2026-12-01 in sea; device cpu

airspace embeddings: {'window': (2, 12, 384), 'context': (2, 384), 'predicted': (2, 4, 384), 'window_normed': (2, 12, 384)}
aircraft embeddings: {'mask': (2, 64), 'embedding': (56, 384), 'patch': (56, 192), 'index': (56, 2), 'hexid': (56,)}
forecasts for 56 aircraft at [1, 2, 5, 10, 15] minutes

aircraft 899088: now -11.9 km east, 46.3 km north, 7016 ft, 244 kt (heard 10 s before the cutoff)
  + 1 min  (47.8819, -122.3869)    6867 ft   229 kt  track 120  P(airborne) 1.00   error  1.28 km (straight line:  4.32 km)
  + 2 min  (47.8435, -122.3189)    6630 ft   214 kt  track 150  P(airborne) 1.00   error  1.75 km (straight line: 11.42 km)
  + 5 min  (47.6843, -122.3205)    5228 ft   181 kt  track 182  P(airborne) 1.00   error  3.13 km (straight line: 45.28 km)
  +10 min  (47.4889, -122.3763)     773 ft   130 kt  track 178  P(airborne) 0.91   error  7.30 km (straight line: 97.68 km)
  +15 min  (47.4334, -122.2841)     602 ft    26 kt  track 150  P(airborne) 0.03   error  1.76 km (straight line: 142.69 km)
...
```

That aircraft is 46 km north of Seattle at 7,000 ft, heading east-southeast. A straight line from its last
report ends up 143 km away after 15 minutes. The model turns it south, brings it down, and expects it on
the ground by then (3% chance it is still airborne). Where it actually was is 1.8 km from that forecast.

## Use it in your own code

```python
from skywatch import hub, inference as sw

model = sw.load(device="cpu")                                     # or "cuda"
region_dir = hub.download_data("bos", "2026-12-01:2026-12-03")    # Boston, three days
ds = sw.dataset(model, "bos", region_dir)
batch = sw.collate([ds[i] for i in range(8)])

win = sw.embed_windows(model, batch)        # airspace embeddings: window [B, 12, 384], predicted [B, 4, 384]
air = sw.aircraft_embeddings(model, batch)  # per-aircraft embeddings: embedding [M, 384]
fc  = sw.own_forecasts(model, batch)        # per-aircraft forecasts in physical units
lat, lon = sw.to_latlon(fc["position"][..., 0], fc["position"][..., 1], ds.cfg.region.ref)
```

| Function | Returns |
|---|---|
| `load(path=None, device="cpu")` | the model in eval mode; `path=None` downloads it |
| `dataset(model, region, region_dir, days=None)` | 2-hour samples (8 past windows) and the truth that followed |
| `embed_windows(model, batch)` | `window`, `window_normed` `[B, T, 384]`, `context` `[B, 384]`, `predicted` `[B, 4, 384]` (15 to 60 min ahead) |
| `aircraft_embeddings(model, batch)` | `embedding` `[M, 384]`, `patch` `[M, 192]`, `index` (sample, slot), `hexid` (ICAO address) |
| `own_forecasts(model, batch)` | `position` `[M, 5, 3]` (km east, km north, kft), `gs_kt`, `track_deg`, `vrate_kfpm`, `mixture`, `outcome` `[M, 5, 4]`, `fresh` |
| `to_latlon(x_km, y_km, ref)` | region coordinates to latitude and longitude |

`M` counts the aircraft in the last past window. Position heads were trained only on aircraft heard within
60 s of the cutoff (`fresh`), so treat forecasts for the others as unreliable.

## Test data

The [dataset](https://huggingface.co/datasets/vselvarajijay/skywatch-1-data) holds the model's test month
(14 Nov to 13 Dec 2026) at the three airports it was scored on. The model **never trained on** these airports:
their airspace was cut out of every training region.

| Region | Airport | Days | Size |
|---|---|---|---|
| `sea` | Seattle (KSEA) | 30 | 1.14 GB |
| `bos` | Boston (KBOS) | 30 | 1.35 GB |
| `hnl` | Honolulu (PHNL) | 30 | 0.46 GB |

```bash
python scripts/download_data.py --sample                              # weights + one Seattle day
python scripts/download_data.py --region bos --days 2026-12-01:2026-12-07
python scripts/download_data.py --region hnl --all                    # a whole month
python scripts/download_data.py --raw                                 # raw ADS-B + METAR, three Seattle days
```

Downloads go into the Hugging Face cache. Add `--local-dir data` to get plain files instead.

### From raw ADS-B

`skywatch.preprocess` turns raw per-airport ADS-B and METAR files into the shards above. To try it on the
raw Seattle sample:

```bash
python scripts/download_data.py --raw --local-dir .    # writes data/raw/sea/
python -m skywatch.preprocess examples/data_sea.yaml   # writes data/prepared/sea/shards/
```

This rebuilds exactly the published shards; `tests/test_inference.py` checks that byte for byte. For another
airport, add it to `skywatch/configs/airports.yaml` and a region to `skywatch/configs/regions_us.yaml`, then copy
`examples/data_sea.yaml`. Raw files follow the [adsb.lol](https://adsb.lol) history format.

## Results

`examples/evaluate.py` scores the per-aircraft forecasts against where each aircraft really went, for every
aircraft heard in the minute before each cutoff, across the whole test month:

```bash
python examples/evaluate.py --region sea --days 2026-11-14:2026-12-13
```

Median position error, model against a straight-line guess from the aircraft's last report (lower is better):

| Ahead | Seattle | Boston | Honolulu |
|---|---|---|---|
| 1 min | **0.24** km vs 0.33 | **0.39** km vs 0.52 | **0.39** km vs 0.53 |
| 2 min | **0.68** km vs 1.15 | **0.93** km vs 1.46 | **1.10** km vs 1.67 |
| 5 min | **2.40** km vs 7.77 | **3.08** km vs 8.26 | **3.66** km vs 9.03 |
| 10 min | **5.15** km vs 25.15 | **6.87** km vs 23.75 | **8.35** km vs 27.47 |
| 15 min | **7.32** km vs 42.35 | **9.94** km vs 37.99 | **11.38** km vs 43.84 |
| Aircraft scored at 5 min | 76,720 | 81,654 | 26,011 |
| Outcome accuracy at 5 min | 91.3% | 89.3% | 84.1% |

The straight line is a weak baseline. The model card uses a stricter one, a learned readout of each
aircraft's own track: adding the embedding cuts that readout's 5-minute error to 0.733 of its size at these
airports (official score, 1,221 m closer; 95% CI 1,055–1,408 m). It also has a benchmark at seven airports outside
the training data, against constant-velocity, constant-turn and IMM trackers. The card also has the traffic-count results
and the verdict against the rules set before training: motion and control pass, counts and the gap rule fail.

`examples/forecast_map.py` draws one moment of Seattle traffic, with each aircraft's forecast and what it
actually did:

<p align="center"><img src="docs/assets/forecast_map.png" width="640" alt="Seattle traffic with 15-minute forecasts and actual paths"></p>

The current weights come from the end of training (step 16,000); the first public ones came from step 2,000 and stay
available as `hub.download_model(revision="step-2000")`. The same minute of Honolulu traffic with each, 10 minutes ahead
(`scripts/compare_checkpoints.py`):

<p align="center"><img src="docs/assets/checkpoints.png" width="900" alt="The same minute of Honolulu traffic forecast at step 2,000, with 6 of 24 aircraft within 3 nm, and at step 16,000, with 12 of 24"></p>

The [project site](https://vselvarajijay.github.io/skywatch/#replay) replays the two busiest hours of the test
month at each held-out airport, and at San Francisco (a training region, on test-month days), with a forecast every minute for every airborne aircraft, each marked right or wrong as it
comes due. It follows one flight at a time, or shows them all; `scripts/build_replay.py` runs the model and writes that data.
[Skywatch Sim](https://vselvarajijay.github.io/skywatch/sim/) follows one flight at a time from above, from the
cockpit and from behind, with the path it flew and the positions the model predicted. Both can draw the step 2,000 forecasts for comparison.

## Research preview

Early, open to poking, not finished.

**Try it for**
- forecasting flights at the held-out airports here (Seattle, Boston, Honolulu), or at your own airport with
  raw ADS-B
- testing it against your own baseline
- exploring what the embeddings learned

**Not ready for**
- flight, air traffic control or any safety use
- airports it has not been tested on, without checking its forecasts there first
- code that needs stable weights or a stable API

**Tell us about** ([open an issue](https://github.com/vselvarajijay/skywatch/issues/new/choose))
- flights where the forecast goes wrong
- what happens at an airport it has never seen
- anything confusing in the setup

Weights, results and interfaces can change without notice during the preview. To keep your results
reproducible, pin the weights and data to a revision of the Hugging Face repos:

```python
model = sw.load(hub.download_model(revision="<commit>"))
region_dir = hub.download_data("sea", "2026-12-01", revision="<commit>")
```

The commit ids are on each repo's *Files and versions* tab.

## Repository

```
skywatch/            the package: model, data pipeline, inference API, Hub downloads
  inference.py       load, dataset, embed_windows, aircraft_embeddings, own_forecasts
  hub.py             download_model, download_data, download_raw
  preprocess.py      raw ADS-B + METAR to shards
  configs/           airports (from OurAirports) and the regions the model knows
examples/            quickstart.py, evaluate.py, forecast_map.py, data_sea.yaml
scripts/             download_data.py; build_replay.py, build_sim_forecasts.py and build_scenery.py (data for the site and the sim);
                     score_turns.py (error on turning and straight flight); compare_checkpoints.py (step 2,000 beside 16,000)
tests/               unit tests and an end-to-end run on the sample
hub/                 the Hugging Face model and dataset cards, published by CI on every change
docs/                the project site (GitHub Pages): the data, the encoder and how it was trained
sim/                 Skywatch Sim: flights from above, cockpit and chase, with actual paths and predicted positions
```

```bash
pip install -e ".[dev,plot]"
pytest -q
```

## Limitations

- Coverage comes from volunteer receivers. It is thinner at low altitude, on the ground and at small fields,
  and aircraft without ADS-B are missing.
- Inputs are surveillance only: no flight plans, clearances, schedules or radio.
- Turns are the weakest airborne case, above all ones that have not started yet. The project site has the
  [numbers, likely causes and ideas for fixing it](https://vselvarajijay.github.io/skywatch/#issues).
- Other known weak spots: arrivals 15 minutes out (many have landed by then) and aircraft on the ground at new
  airports. See the model card.

## License

Code: [Apache-2.0](LICENSE). Model weights: research-preview license, see the
[model card](https://huggingface.co/vselvarajijay/skywatch-1). Data: derived from [adsb.lol](https://adsb.lol)
under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), with weather from the Iowa Environmental
Mesonet; see [LICENSE-DATA.txt](LICENSE-DATA.txt).
