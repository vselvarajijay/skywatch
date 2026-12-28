# Skywatch

**Airspace-JEPA: a joint-embedding predictive model of the air traffic around airports, tested at airports it never
trained on.**

[Model](https://huggingface.co/vselvarajijay/Airspace-JEPA) ·
[Test data](https://huggingface.co/datasets/vselvarajijay/Airspace-JEPA-data) ·
[How it was built](https://vselvarajijay.github.io/skywatch/) ·
[Replay](https://vselvarajijay.github.io/skywatch/#replay) ·
[Issues](https://github.com/vselvarajijay/skywatch/issues/new/choose)

Air traffic is a set of interacting agents, partly observed, with a future that has several plausible outcomes. A lot
of what the sensors report (jitter, dropouts, the timing of reports) is not worth predicting. That makes it a natural
test for predicting in representation space. Airspace-JEPA learns from recorded ADS-B tracks and weather reports by
predicting the embeddings of future windows, of hidden aircraft, and of each aircraft's own next 15 minutes.

This repository has the inference code, the evaluation and the data pipeline. The training code is not here; the
[model card](https://huggingface.co/vselvarajijay/Airspace-JEPA) gives the full recipe. The model was called
Skywatch-1 until 27 December 2026.

> Research preview. Weights, results and interfaces can change. Not for flight, air traffic control or any safety use.

## Main findings

1. **Predicting an aircraft's own future embedding teaches motion with no position loss.** Predicting the embeddings
   of whole windows and of hidden aircraft does not. See the [ablation](#ablation-what-teaches-motion).
2. **It transfers.** At three airports whose airspace was cut out of training, adding the embedding to a learned
   readout of the aircraft's own track cuts the median 5-minute position error by 27% (ratio 0.733).
   The same network with random weights gives no gain (1.000 to 1.007).
3. **It does not transfer everywhere.** Probes for landing and takeoff counts lose to gradient boosting on raw counts at
   two of those three airports, and the model fails two of the four criteria set before training.

## Model

The input is a set of aircraft, cut into 15-minute windows. Each aircraft is a track on a 10-second grid: position,
altitude, ground speed, track angle, climb rate, flags, and its offset from the nearest airport. Each airport adds one
weather token (the latest METAR, with the airport's position, elevation and number of runways). Airport names, runway
layouts, procedures, flight plans and clearances are not inputs.

```
                                   15 min of tracks + weather, up to the cutoff
                                                     |
   tokenizer   f_tok      each track -> 15 one-minute patch tokens -> one aircraft token
   encoder     f_win      attention over the set of aircraft, weather and 4 summary tokens
                                                     |
          +------------------------------------------+------------------------------+
          |                                          |                              |
   context encoder                          predictor (masked)               forecaster
   8 windows of summaries, 2 h              visible aircraft                 one aircraft's patches, its token
          |                                          |                       and the window summary
   predictor (future)                                |                              |
          |                                          |                              |
   summaries at +15, 30, 45, 60 min         tokens of hidden aircraft        its patch token at +1, 2, 5, 10, 15 min
                                                                                    |
                                                                             heads: position, state, outcome
```

47.2 M parameters: 31.6 M trained and a 15.6 M target encoder. All horizons are predicted in parallel; there is no
rollout. The per-aircraft forecasts use only the last 15-minute window. The two-hour context is used only to predict
the airspace as a whole.

### Objective

Targets come from an exponential moving average $\bar f$ of the tokenizer and window encoder (momentum 0.996 rising to
1.0), with a stop-gradient and LayerNorm. With $\ell$ the smooth-L1 loss, the prediction terms all have the form

```math
\mathcal{L}_{\text{pred}} = \ell\big( g(f(x), q),\ \text{sg}[\mathrm{LN}(\bar f(y))] \big)
```

where $x$ is the visible context, $y$ the hidden part, and $q$ says what is asked for: a horizon, or where a hidden
aircraft was first heard.

| Term | Predicts | Space | Weight |
|---|---|---|---|
| Future windows | summary tokens of the next 4 windows | embedding | 1.0, 0.8, 0.6, 0.5 |
| Hidden aircraft | tokens of the 30 to 50% of aircraft removed, mostly in contiguous blocks | embedding | 0.5 |
| Own future | each aircraft's patch token at 1, 2, 5, 10 and 15 min | embedding | 1.0 |
| Variance | spread of each summary dimension, against collapse | embedding | 0.02 |
| Heads | current state, future state, position mixture, outcome | physical units | 0.83, 0.46, 0.011, 0.076 |

### Where it departs from a pure JEPA

- **The released model is not trained in embedding space alone.** The heads are trained with the rest and their gradients
  reach the encoder. They need no human labels, since the targets are the aircraft's own later reports, but
  they are supervised in physical units. The ablation below separates the two.
- **It is not conditioned on actions.** It predicts how traffic evolves and cannot answer what would happen if an
  aircraft were given a different instruction. It is a world model in that limited sense, and not one to plan with.
- **The predictor is deterministic.** It has no latent variable for the unknown part of the future. Several outcomes are
  represented only in the decoded output, by a 5-component position mixture at 5, 10 and 15 minutes.
- **Collapse is avoided** by the moving-average target and stop-gradient, plus a small variance term.
- **Positions are decoded as corrections to dead reckoning**, so part of the short-range skill comes from the physics,
  not from the network. This is why the main metric below compares against a learned readout and not a straight line.

## Results

### Ablation: what teaches motion

Four models of one region (San Francisco Bay Area, 4,000 steps), the same except for the loss and the modules it needs. The score compares two
learned readouts of an aircraft's position in 5 minutes: one sees the track and the embedding, the other the track
alone. It is the ratio of their median errors, so below 1 the embedding adds something the track does not show. 33,157
aircraft on validation days.

| Loss | Loss on physical units | Ratio | Gain, 95% CI |
|---|---|---|---|
| A. Future windows + hidden aircraft | none | 0.995 | 15 m (−10 to 38) |
| **B. A + own future embedding** | **none** | **0.919** | **254 m (215 to 309)** |
| C. A + current-state head | current state | 1.008 | −25 m (−40 to −4) |
| D. B + all heads | current and future | 0.879 | 380 m (318 to 438) |

What is predicted matters more than whether physical units are supervised: C has a physical loss and learns no motion,
B has none and does. The heads add a smaller, further gain. The released model is D trained on 209 regions. The
ablation has not been repeated at that scale.

### Transfer to unseen airports

Seattle, Boston and Honolulu, 14 November to 13 December 2026. Every position inside 120 nm of them was removed from all
training regions, and the dates are held out too. Same ratio as above, 49,353 aircraft.

| Model | 5-minute ratio |
|---|---|
| **Airspace-JEPA**, 209 regions, step 16,000 | **0.733** (1,221 m closer, 95% CI 1,055 to 1,408) |
| Same run, step 2,000 | 0.834 |
| Same setup, 22 regions | 0.851 |
| Control without the per-aircraft terms | 0.999 |
| Random weights, 3 seeds | 1.000 to 1.007 |

By airport: Seattle 0.64, Boston 0.76, Honolulu 0.86.

### Decoded forecasts

Median position error of the model's own forecasts, with no readout fitted, against a straight line from the last
report. The straight line is a weak baseline, given for scale.

| Ahead | Seattle | Boston | Honolulu |
|---|---|---|---|
| 1 min | **0.24** km vs 0.33 | **0.39** km vs 0.52 | **0.39** km vs 0.53 |
| 2 min | **0.68** km vs 1.15 | **0.93** km vs 1.46 | **1.10** km vs 1.67 |
| 5 min | **2.40** km vs 7.77 | **3.08** km vs 8.26 | **3.66** km vs 9.03 |
| 10 min | **5.15** km vs 25.15 | **6.87** km vs 23.75 | **8.35** km vs 27.47 |
| 15 min | **7.32** km vs 42.35 | **9.94** km vs 37.99 | **11.38** km vs 43.84 |

At seven more airports in six countries, none of them in training, the median 5-minute error is 4.84 km, against 12.42 km for an
interacting-multiple-model tracker and 12.68 km for constant velocity.

<p align="center"><img src="docs/assets/forecast_map.png" width="560" alt="Seattle traffic with forecast positions at 1 to 15 minutes and the paths flown"></p>

### What fails

- **Traffic counts.** A probe on the window embedding, predicting landings and takeoffs in the next 30 minutes, scores
  0.282 at the held-out airports against 0.438 at trained ones. Gradient boosting on raw counts beats it at Boston and
  Honolulu.
- **Two of four criteria fixed before training.** Motion and the random-weights control pass. Counts and the gap between
  trained and held-out airports fail.
- **Turns that have not started.** At 5 minutes, half of the aircraft about to turn are off by more than 6 km.
- **Arrivals at 15 minutes.** The embedding makes them worse than the track alone (ratio 1.12).
- **One minute ahead.** The embedding adds only 3%.

The [model card](https://huggingface.co/vselvarajijay/Airspace-JEPA#evaluation) has every table, with results by flight
type and airport.

## Quickstart

Python 3.10 or later. It runs on a laptop CPU.

The weights are free but gated. Sign in to Hugging Face, accept the terms on the
[model page](https://huggingface.co/vselvarajijay/Airspace-JEPA) (this shares your username and email with the author),
and create a [read token](https://huggingface.co/settings/tokens). The test data needs no account.

```bash
git clone https://github.com/vselvarajijay/skywatch
cd skywatch
pip install -e ".[plot]"
hf auth login      # once; paste the read token
```

```bash
python examples/quickstart.py      # downloads the weights (189 MB) and one day of Seattle traffic (35 MB)
```

To reproduce the decoded-forecast table, one region at a time:

```bash
python examples/evaluate.py --region sea --days 2026-11-14:2026-12-13
```

### In your own code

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

The [dataset](https://huggingface.co/datasets/vselvarajijay/Airspace-JEPA-data) holds the model's test month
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

- Coverage comes from volunteer receivers. It is thinner at low altitude, on the ground and at small fields, and
  aircraft without ADS-B are missing.
- Inputs are surveillance and weather only. Intent (flight plans, clearances, runway in use) has to be inferred, and
  often cannot be.
- The project site has the [error on turns, likely causes and what we would try next](https://vselvarajijay.github.io/skywatch/#issues).
- To keep results reproducible, pin a revision: `sw.load(hub.download_model(revision="step-16000"))`. The first public
  weights are `step-2000`.

## Related work

- Y. LeCun, [A Path Towards Autonomous Machine Intelligence](https://openreview.net/forum?id=BZ5a1r-kVsf), 2022.
- M. Assran et al., [Self-Supervised Learning from Images with a Joint-Embedding Predictive Architecture](https://arxiv.org/abs/2301.08243) (I-JEPA), 2023.
- A. Bardes et al., [Revisiting Feature Prediction for Learning Visual Representations from Video](https://arxiv.org/abs/2404.08471) (V-JEPA), 2024.
- A. Bardes, J. Ponce, Y. LeCun, [VICReg](https://arxiv.org/abs/2105.04906), 2021, for the variance term.

## Citation

```bibtex
@misc{airspacejepa_2026,
  title  = {Airspace-JEPA: a JEPA world model of terminal airspace (research preview)},
  author = {vselvarajijay},
  year   = {2026},
  url    = {https://huggingface.co/vselvarajijay/Airspace-JEPA}
}
```

## License

Code: [Apache-2.0](LICENSE). Model weights: research-preview license, see the
[model card](https://huggingface.co/vselvarajijay/Airspace-JEPA). Data: derived from [adsb.lol](https://adsb.lol)
under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), with weather from the Iowa Environmental
Mesonet; see [LICENSE-DATA.txt](LICENSE-DATA.txt).
