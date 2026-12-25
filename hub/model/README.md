---
license: other
license_name: research-preview
library_name: pytorch
pipeline_tag: time-series-forecasting
tags:
- jepa
- self-supervised-learning
- world-model
- aviation
- ads-b
- air-traffic
- trajectory-forecasting
---

![skywatch, research preview: an open JEPA world model of the airspace around airports](https://huggingface.co/vselvarajijay/skywatch-1/resolve/main/assets/banner.png)

# Skywatch-1 (research preview)

Skywatch-1 is a self-supervised world model of the airspace around airports. It reads the last two hours of traffic within 60 nm of an airport, plus the latest weather, and forecasts where each aircraft will be 1 to 15 minutes ahead. It also gives embeddings of each aircraft and of the whole airspace.

It is a 47 M-parameter JEPA (Joint-Embedding Predictive Architecture): it learns by predicting the *embedding* of what comes next instead of reconstructing raw ADS-B reports. Its inputs contain no airport names, runway layouts or procedures, so it can be run at airports it has never seen. We score it at three of them: Seattle, Boston and Honolulu.

**[Code](https://github.com/vselvarajijay/skywatch)** · **[Test data](https://huggingface.co/datasets/vselvarajijay/skywatch-1-data)** · **[Report a problem](https://github.com/vselvarajijay/skywatch/issues/new/choose)**

> **Not for flight, air traffic control or any safety use.** This is an early checkpoint. Weights, results and interfaces can change without notice, so pin a revision if you need reproducible numbers.

## Results at a glance

Median position error at airports the model never trained on, against a straight line from each aircraft's last report, for every aircraft heard in the minute before each cutoff. Test month: 14 Nov to 13 Dec 2026. Lower is better.

| Ahead | Seattle: model | straight line | Boston: model | straight line | Honolulu: model | straight line |
|---|---|---|---|---|---|---|
| 1 min | **0.32 km** | 0.33 km | **0.47 km** | 0.52 km | **0.46 km** | 0.53 km |
| 2 min | **0.90 km** | 1.15 km | **1.14 km** | 1.46 km | **1.26 km** | 1.67 km |
| 5 min | **3.46 km** | 7.77 km | **4.13 km** | 8.26 km | **4.46 km** | 9.03 km |
| 10 min | **8.70 km** | 25.15 km | **9.27 km** | 23.75 km | **10.74 km** | 27.47 km |
| 15 min | **12.99 km** | 42.35 km | **13.23 km** | 37.99 km | **16.68 km** | 43.84 km |

At 5 minutes the model roughly halves the error. A straight line is a weak baseline, so see [Evaluation](#evaluation) for a stricter one and for where the model falls short. To reproduce this table, run `examples/evaluate.py` from the code repository.

## Quickstart

Python 3.10 or later. A GPU is optional.

```bash
git clone https://github.com/vselvarajijay/skywatch
cd skywatch
pip install -e .
python examples/quickstart.py
```

The first run downloads the weights (189 MB) and one day of Seattle traffic (35 MB). After that it takes a few seconds on a CPU.

To use the model in your own code:

```python
from datetime import date
from skywatch import hub, inference as sw

model = sw.load(device="cpu")                          # or "cuda"; downloads the weights
region_dir = hub.download_data("sea", "2026-12-01")
ds = sw.dataset(model, "sea", region_dir, days=[date(2026, 12, 1)])
batch = sw.collate([ds[i] for i in range(4)])

win = sw.embed_windows(model, batch)        # airspace embeddings
air = sw.aircraft_embeddings(model, batch)  # per-aircraft embeddings
fc = sw.own_forecasts(model, batch)         # per-aircraft forecasts, physical units

pos = fc["position"].cpu()                  # [aircraft, horizon, (km east, km north, altitude in kft)]
lat, lon = sw.to_latlon(pos[..., 0], pos[..., 1], ds.cfg.region.ref)
```

To pin this checkpoint, pass a commit id from the *Files and versions* tab: `sw.load(hub.download_model(revision="<commit>"))`.

## What it returns

| Function | Main outputs |
|---|---|
| `embed_windows` | `window` `[B, T, 384]`, one embedding per 15-minute window; `context` `[B, 384]`, the last two hours; `predicted` `[B, 4, 384]`, the next hour at 15, 30, 45 and 60 min |
| `aircraft_embeddings` | `embedding` `[M, 384]`, each aircraft after attending to all other traffic and the weather; `patch` `[M, 192]`, its own latest minute; `hexid`, its ICAO address |
| `own_forecasts` | `position` `[M, 5, 3]`, `gs_kt`, `track_deg` and `vrate_kfpm` `[M, 5]` at 1, 2, 5, 10 and 15 min; `mixture`, 5 components at 5, 10 and 15 min; `outcome` `[M, 5, 4]`, the probability of being airborne in the area, on the ground, gone from the area, or out of coverage; `fresh` |

`B` is the number of samples. `T` is 12: each sample holds 8 past windows plus the 4 that follow them, so `window` can be compared with `predicted`. The model reads only the 8 past ones. `M` is the number of aircraft in the last past window.

Two things to know before you use the forecasts:

- **Check `fresh`.** Position heads were trained only on aircraft heard within 60 s of the cutoff. Treat forecasts for the others as unreliable.
- **Forecast times are 10 s short of the minute.** Each forecast is for the cutoff plus minutes × 60 − 10 s. That matched the training target time for 77% of aircraft on test samples.

The docstrings in [`inference.py`](https://github.com/vselvarajijay/skywatch/blob/main/skywatch/inference.py) describe every output.

## Intended use

**Use it for** research on air traffic: trajectory and traffic-flow forecasting, transfer to new airports, and probing what the embeddings learn. Anomaly detection (go-arounds, holding, unusual tracks) is a natural next use, but it has not been evaluated on this checkpoint.

**Do not use it for** operational air traffic control, separation or flight safety decisions. At an airport it has not been tested on, check its forecasts there first.

## Evaluation

All scores are on 14 Nov to 13 Dec 2026. "Held-out" means Seattle (KSEA), Boston (KBOS) and Honolulu (PHNL). "Earlier model" is the same setup trained on 22 regions and 22 days.

**Status:** traffic-count and motion scores for the test month are final. The final score on 61 further reserved days is not done yet.

**Against the rules we set before training:** motion passes, and so does the control check (the gain comes from training, not the architecture). Counts fail (the probe beats gradient boosting only at Seattle; the rule asks for 2 of 3 airports), and so does the gap rule (held-out counts are 55% of the trained-region score; the rule asks for 70%).

### Does the embedding help beyond the aircraft's own track?

This is the stricter motion test. We compare a learned readout on embedding + track with the same readout on the track alone, and report the ratio of median 5-minute position errors. Below 1, the embedding helps.

| Model | Check | Held-out ratio |
|---|---|---|
| **Skywatch-1** | official | **0.834** (759 m closer, 95% CI 617–922 m; 49,353 aircraft) |
| Earlier model | official | 0.851 (677 m closer, 95% CI 535–836 m) |
| Control trained without per-aircraft forecasting | official | 0.999 |
| Untrained network, same architecture (3 seeds) | official | 1.000–1.007 |
| Skywatch-1 | in-training | 0.746 |
| Earlier model | in-training | 0.815 |

The in-training check uses a quicker readout than the official test, so compare official with official and in-training with in-training.

**Held-out motion ratio by flight type, this checkpoint.** Official scores, pooled over the three airports. Lower is better; above 1, the embedding hurts.

| Flight type | 1 min | 2 min | 5 min | 10 min | 15 min |
|---|---|---|---|---|---|
| All | 1.02 | 0.92 | **0.83** | 0.78 | 0.86 |
| Arrivals | 0.94 | 0.92 | 0.78 | 0.94 | 0.91 |
| Departures | 0.99 | 0.97 | 0.93 | 0.86 | 0.84 |
| Overflights and other | 1.04 | 0.94 | 0.81 | 0.77 | 0.86 |
| Turning | 1.03 | 0.97 | 0.93 | 0.87 | 0.91 |
| On the ground | 1.04 | 0.97 | 1.12 | 0.84 | 0.94 |

By airport, all flights at 5 minutes: Seattle 0.75, Boston 0.85, Honolulu 0.95.

### Traffic counts

An MLP probe on the window embedding predicts landings and takeoffs in the next 30 minutes. The score is 1 − (probe error ÷ error of assuming the next 30 minutes repeat the last 15). Higher is better. The probe is fitted on trained regions only.

| Airports | Earlier model | Skywatch-1 |
|---|---|---|
| Trained | 0.404 | **0.417** |
| Held-out, pooled | 0.137 | **0.230** |
| Seattle | 0.140 | **0.327** |
| Boston | **0.151** | 0.116 |
| Honolulu | 0.115 | **0.249** |

Training on more airports and days raised the pooled held-out score, but Boston got worse. Gradient boosting on raw counts still beats the probe at two of the three held-out airports. Counts transfer less well than motion, probably because traffic levels and schedules are local to each airport.

<details>
<summary>Findings from the earlier model</summary>

- **The motion gain carried over to new airports.** The earlier model scored 0.851 at held-out airports. A model trained only on the Bay Area scored 0.82 at its own airports.
- **The gain came from other traffic.** Removing the other aircraft from the input lost most of it.
- **Per-aircraft forecasting mattered.** A control trained without it added nothing over the track alone (1.00).

**Held-out motion ratio by flight type.** Official scores. Lower is better; above 1, the embedding hurts.

| Flight type | 2 min | 5 min | 10 min | 15 min |
|---|---|---|---|---|
| Arrivals | 0.84 | 0.86 | 0.55 | 1.36 |
| Departures | 0.98 | 0.94 | 0.76 | 0.86 |
| Overflights | 0.94 | 0.84 | 0.69 | 0.80 |
| On the ground | 0.97 | 1.00 | 0.86 | 0.92 |

By airport, all flights at 5 minutes: Seattle 0.77, Boston 0.88, Honolulu 0.955.

</details>

## Limitations

- **Coverage.** Data comes from volunteer receivers. It is thinner at low altitude, on the ground, at small fields and outside North America and Europe. Aircraft without ADS-B are missing.
- **Surveillance only.** The model sees no flight plans, clearances, schedules, runway layouts or radio.
- **One minute ahead,** it barely beats a straight line at Seattle (0.32 km against 0.33 km), and the embedding adds nothing over the track alone at that horizon (ratio 1.02).
- **Turns are the weakest airborne case,** above all turns that have not started yet. The embedding helps turning aircraft less than others (5-minute ratio 0.93 against 0.83 for all flights) and slightly hurts them at Honolulu (1.05).
- **Aircraft on the ground at new airports:** the embedding makes 5-minute forecasts worse (ratio 1.12 pooled, 1.62 at Honolulu).
- **Traffic counts at new airports** are below gradient boosting on raw counts at Boston and Honolulu.

## Model details

47.2 M parameters: 31.6 M trained, plus a 15.6 M EMA copy of the window encoder that serves as the training target and produces the per-aircraft embeddings.

| Part | What it does | Shape | Params |
|---|---|---|---|
| Aircraft tokenizer | Turns each aircraft's 15-minute track into 15 one-minute patches | 2 layers, dim 192, 6 heads | 1.1 M |
| Window encoder | Attends across all aircraft in a window, the weather and 4 summary tokens | 8 layers, dim 384, 6 heads | 14.5 M |
| Context encoder | Reads the last 8 windows (2 hours) with time of day, day of week and holidays | 4 layers | 7.3 M |
| Predictor | Predicts embeddings of the next 4 windows, and of hidden aircraft | 6 layers, dim 256, 4 heads | 5.0 M |
| Forecaster | Predicts each aircraft's future in embedding space | 4 layers, dim 256, 4 heads | 3.5 M |
| Heads | Turn embeddings into position, state and outcome, as a correction to dead reckoning | | 0.35 M |
| Target encoder | EMA of the tokenizer and window encoder, momentum 0.996 → 1.0 | | 15.6 M |

<details>
<summary>Inputs</summary>

**Per aircraft, every 10 s:** position in km east and north of the region's reference airport; altitude in kft above sea level (pressure altitude corrected with the local altimeter setting); ground speed; track as sine and cosine; vertical rate; on-ground, interpolated and valid flags; compressed offset from the nearest airport and height above it; ADS-B emitter category. A flight phase (enroute, approach, climb-out, landed, took off, surface) is worked out only from reports inside the window.

**Weather, per airport:** the latest METAR already issued, with wind, gusts, visibility, ceiling, temperature and dew-point spread, altimeter, precipitation and flight category. Each airport's weather token also carries its position, elevation and number of runways, not its name.

**Causality:** every input comes from inside the window or before it. Interpolated steps that would need a later report are dropped. Whole-track labels (landings, runway in use, go-arounds) are evaluation targets only.

</details>

<details>
<summary>Training objective</summary>

1. Smooth-L1 in embedding space against the target encoder at 15, 30, 45 and 60 min (weights 1.0, 0.8, 0.6, 0.5).
2. Masked-aircraft prediction. 30–50% of the aircraft in a window are hidden: a neighbourhood around an aircraft (40% of the time), a wedge of sky around an airport (40%) or at random (20%).
3. A per-aircraft embedding forecast (weight 1.0).
4. Future position and state as a correction to dead reckoning (0.46), current state (0.83), position mixture (0.011) and outcome (0.076). Short pilot runs set these weights so that each head gets a fixed share of the encoder's gradient. None was tuned on results.
5. A variance term against collapse (0.02).

</details>

<details>
<summary>Training run and checkpoint choice</summary>

- 16,000 steps, batch 128 × 4 accumulation, bf16, about 27 hours on one NVIDIA GB10 (DGX Spark).
- AdamW (β 0.9/0.95, weight decay 0.05), peak learning rate 1.5e-4, 5% warm-up, cosine decay to 1e-6, gradient clip 1.0.
- **The released checkpoint is step 2,000 of 16,000.** It had the best selection score, a count probe plus a quick motion readout on validation days of the trained regions. That rule was fixed before training. The final step scored within 0.5% of it.

</details>

## Training data

- **Positions:** the [adsb.lol](https://adsb.lol/) volunteer receiver archive. **Weather:** METARs from the Iowa Environmental Mesonet.
- **209 regions,** each a 60 nm circle below 18,000 ft: 22 large US regions, 43 large airports outside the US, and 144 small US fields, mostly untowered.
- **5,898 airport-days** between 14 Dec 2024 and 12 Oct 2026: about 1.5 M training samples and 3.4 M aircraft-hours.

**Held out by airspace, not by name.** Every position inside a held-out airport's circle (120 nm for large airports, 60 nm for small fields) is dropped from every training region, whichever airport it was collected for. A leak check over the 34 training regions near held-out airspace found no training token inside it. The following were never trained on:

- Seattle, Boston and Honolulu, which are the scoring airports;
- London Heathrow and Gatwick, Calgary, Melbourne, Lisbon and São Paulo;
- small fields around Seattle and Boston.

**Held out by date.** At every airport, training skips the validation and test months (14 Oct to 13 Dec 2026) and 61 reserved days with their neighbours (every 6th day from 14 Dec 2024).

<details>
<summary>Cleaning</summary>

- Reports implying more than 650 kt or 8,000 ft/min are dropped.
- Tracks are split at gaps over 2 minutes. Shorter gaps are interpolated.
- Ground vehicles, parked aircraft, TIS-B fragments and surface reports away from an airport are removed.
- Light aircraft that report airborne while taxiing are corrected to on-ground.

</details>

## Files and versions

| File | |
|---|---|
| `model.safetensors` | weights (float32, 506 tensors, 189 MB; no optimizer state) |
| `config.json` | model, window and sample settings, feature order, vocabularies, training settings, step and selection score |
| `normalisation.json` | per-feature mean and spread used in training |
| `manifest.json` | sha256 of each file and parameter counts; `hub.verify_model` checks against it |

| Version | Date | |
|---|---|---|
| round 2 D, step 2,000 | 23 Dec 2026 | First public weights. 209 regions. Held-out count scores final; motion interim |
| (same weights) | 24 Dec 2026 | Card only: official held-out motion (0.834), verdict against the pre-set rules, weak spots |

## License

- **Weights:** released as a research preview. No formal license text has been published yet. To ask about a specific use, open a [discussion](https://huggingface.co/vselvarajijay/skywatch-1/discussions).
- **Code on GitHub:** [Apache-2.0](https://github.com/vselvarajijay/skywatch/blob/main/LICENSE).
- **Data:** contains information from adsb.lol, which is made available under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). METAR observations courtesy of the Iowa Environmental Mesonet, Iowa State University. See `LICENSE-DATA.txt`.

## Citation

```bibtex
@misc{skywatch1_2026,
  title  = {Skywatch-1: a JEPA world model of terminal airspace (research preview)},
  author = {vselvarajijay},
  year   = {2026},
  url    = {https://huggingface.co/vselvarajijay/skywatch-1}
}
```

---

<sub>This card is published from [`hub/model/README.md`](https://github.com/vselvarajijay/skywatch/blob/main/hub/model/README.md) on GitHub; edit it there.</sub>
