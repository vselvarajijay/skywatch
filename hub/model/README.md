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

# Airspace-JEPA (research preview)

Airspace-JEPA is a self-supervised world model of the airspace around airports. From the last 15 minutes of traffic within 60 nm of an airport, plus the latest weather, it forecasts where each aircraft will be 1 to 15 minutes ahead. From the last two hours it predicts embeddings of the whole airspace over the next hour. It is the model behind the [Skywatch](https://github.com/vselvarajijay/skywatch) project, and was called Skywatch-1 until 27 Dec 2026; the old links redirect here.

It is a 47 M-parameter JEPA (Joint-Embedding Predictive Architecture): it learns by predicting the *embedding* of what comes next instead of reconstructing raw ADS-B reports. It is not trained in embedding space alone: small heads that decode position, state and outcome are trained with it, and their gradients reach the encoder. [What the embedding loss does by itself](#what-does-the-embedding-loss-do-by-itself) separates the two. Nothing in it is conditioned on actions, so it predicts traffic and cannot plan it. Its inputs contain no airport names, runway layouts or procedures, so it can be run at airports it has never seen. We score it at three of them: Seattle, Boston and Honolulu.

**[Code](https://github.com/vselvarajijay/skywatch)** · **[Test data](https://huggingface.co/datasets/vselvarajijay/Airspace-JEPA-data)** · **[Report a problem](https://github.com/vselvarajijay/skywatch/issues/new/choose)**

> **Not for flight, air traffic control or any safety use.** This is an early checkpoint. Weights, results and interfaces can change without notice, so pin a revision if you need reproducible numbers.

## Results at a glance

Median position error at airports the model never trained on, against a straight line from each aircraft's last report, for every aircraft heard in the minute before each cutoff. Test month: 14 Nov to 13 Dec 2026. Lower is better.

| Ahead | Seattle: model | straight line | Boston: model | straight line | Honolulu: model | straight line |
|---|---|---|---|---|---|---|
| 1 min | **0.24 km** | 0.33 km | **0.39 km** | 0.52 km | **0.39 km** | 0.53 km |
| 2 min | **0.68 km** | 1.15 km | **0.93 km** | 1.46 km | **1.10 km** | 1.67 km |
| 5 min | **2.40 km** | 7.77 km | **3.08 km** | 8.26 km | **3.66 km** | 9.03 km |
| 10 min | **5.15 km** | 25.15 km | **6.87 km** | 23.75 km | **8.35 km** | 27.47 km |
| 15 min | **7.32 km** | 42.35 km | **9.94 km** | 37.99 km | **11.38 km** | 43.84 km |

At 5 minutes the model cuts the error to about a third. A straight line is a weak baseline, so see [Evaluation](#evaluation) for a stricter one and for where the model falls short. To reproduce this table, run `examples/evaluate.py` from the code repository.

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

To pin this checkpoint, pass its tag: `sw.load(hub.download_model(revision="step-16000"))`. The first weights are `revision="step-2000"`.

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

**Against the rules we set before training** (scored on the first weights, step 2,000; the step 16,000 weights give the same pass and fail): motion passes, and so does the control check (the gain comes from training, not the architecture). Counts fail (the probe beats gradient boosting only at Seattle; the rule asks for 2 of 3 airports), and so does the gap rule (held-out counts are 55% of the trained-region score; the rule asks for 70%).

### Does the embedding help beyond the aircraft's own track?

This is the stricter motion test. We compare a learned readout on embedding + track with the same readout on the track alone, and report the ratio of median 5-minute position errors. Below 1, the embedding helps.

| Model | Check | Held-out ratio |
|---|---|---|
| **Airspace-JEPA** (step 16,000) | official | **0.733** (1,221 m closer, 95% CI 1,055–1,408 m; 49,353 aircraft) |
| Airspace-JEPA, first weights (step 2,000) | official | 0.834 (759 m closer, 95% CI 617–922 m) |
| Earlier model | official | 0.851 (677 m closer, 95% CI 535–836 m) |
| Control trained without per-aircraft forecasting | official | 0.999 |
| Untrained network, same architecture (3 seeds) | official | 1.000–1.007 |
| Airspace-JEPA (step 2,000) | in-training | 0.746 |
| Earlier model | in-training | 0.815 |

The in-training check uses a quicker readout than the official test, so compare official with official and in-training with in-training.

**Held-out motion ratio by flight type, this checkpoint.** Official scores, pooled over the three airports. Lower is better; above 1, the embedding hurts.

| Flight type | 1 min | 2 min | 5 min | 10 min | 15 min |
|---|---|---|---|---|---|
| All | 0.97 | 0.86 | **0.73** | 0.70 | 0.78 |
| Arrivals | 0.89 | 0.85 | 0.73 | 0.88 | 1.12 |
| Departures | 0.89 | 0.88 | 0.82 | 0.82 | 0.81 |
| Overflights and other | 1.01 | 0.87 | 0.72 | 0.68 | 0.77 |
| Turning | 0.95 | 0.89 | 0.84 | 0.83 | 0.87 |
| On the ground | 1.01 | 0.91 | 0.77 | 0.84 | 0.96 |

By airport, all flights at 5 minutes: Seattle 0.64, Boston 0.76, Honolulu 0.86. The first weights (step 2,000) scored 1.02, 0.92, 0.83, 0.78 and 0.86 for all flights, and 0.75, 0.85 and 0.95 by airport.

### What does the embedding loss do by itself?

Four models of one region (the Bay Area, 4,000 steps), the same except for their training loss. The score is the 5-minute ratio above, on 33,157 aircraft from validation days. Below 1, the embedding helps.

| Training loss | Position labels | Ratio | Gain (95% CI) |
|---|---|---|---|
| A: JEPA on windows and hidden aircraft | no | 0.995 | 15 m (−10 to 38) |
| **B: A + embedding of each aircraft's own future** | **no** | **0.919** | **254 m (215 to 309)** |
| C: A + head for each aircraft's current state | current only | 1.008 | −25 m (−40 to −4) |
| D: B + state, future, mixture and outcome heads | yes | 0.879 | 380 m (318 to 438) |

Predicting the embedding of each aircraft's own future teaches motion with no position loss at all (B). Adding the decoding heads helps further (D). This checkpoint uses D, on 209 regions. On the Bay Area's test days B scored 0.839 and D 0.818. The ablation has not been repeated at 209 regions.

### Traffic counts

An MLP probe on the window embedding predicts landings and takeoffs in the next 30 minutes. The score is 1 − (probe error ÷ error of assuming the next 30 minutes repeat the last 15). Higher is better. The probe is fitted on trained regions only.

| Airports | Earlier model | Airspace-JEPA, step 2,000 | Airspace-JEPA, step 16,000 |
|---|---|---|---|
| Trained | 0.404 | 0.417 | **0.438** |
| Held-out, pooled | 0.137 | 0.230 | **0.282** |
| Seattle | 0.140 | 0.327 | **0.367** |
| Boston | 0.151 | 0.116 | **0.241** |
| Honolulu | 0.115 | **0.249** | 0.224 |

The step 16,000 weights score higher than the first weights everywhere except Honolulu. Gradient boosting on raw counts still beats the probe at Boston and Honolulu. Counts transfer less well than motion, probably because traffic levels and schedules are local to each airport.

### Benchmark: seven airports outside the training data

The model's own position forecasts (no readout fitted) against three standard trackers, at seven airports in six countries that are in no training data: London Heathrow, London Gatwick, Calgary, Melbourne, Lisbon, São Paulo Guarulhos and Pittsburgh–Butler. Test month: 14 Nov to 13 Dec 2026, every aircraft airborne and heard in the 30 seconds before each cutoff. Median of the seven airports' median errors. Lower is better.

| Method | 1 min | 2 min | 5 min | 10 min |
|---|---|---|---|---|
| Straight line (constant velocity) | 0.36 km | 1.68 km | 12.68 km | 33.66 km |
| Constant turn | 0.54 km | 2.38 km | 13.84 km | 30.45 km |
| IMM filter (straight + turn) | 0.44 km | 1.92 km | 12.42 km | 28.72 km |
| Airspace-JEPA, step 2,000 | 0.39 km | 1.39 km | 6.23 km | 13.32 km |
| **Airspace-JEPA, step 16,000** | **0.31 km** | **1.01 km** | **4.84 km** | **8.18 km** |

- **At every one of the seven airports** it beats the straight line at 1, 2 and 5 minutes. At 5 minutes its error ranges from 3.1 km (Pittsburgh–Butler) to 5.7 km (Heathrow), against 6.7 to 17.4 km for the straight line.
- **Aircraft about to turn** (track changes by 20° or more later, not turning yet): 1.49, 3.03 and 6.04 km at 1, 2 and 5 minutes, against 2.26, 5.39 and 18.74 km for the straight line.
- **Straight-flying aircraft:** 0.18, 0.58 and 2.88 km, against 0.19, 0.67 and 4.19 km. The first weights were worse than the straight line here at 1 minute (0.22 km).
- **How far ahead it is reliable:** within 3 nm (5.6 km) for 99% of aircraft at 1 minute, 90% at 2 minutes and 57% at 5 minutes. Every method, ours included, keeps 95% of aircraft within 3 nm for only about a minute.
- Heathrow and Gatwick share most of their traffic, so they are close to one test, not two. Pittsburgh–Butler's 60 nm area overlaps a sliver of the Pittsburgh International area, which is in training.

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
- **One minute ahead,** the gain is small: the embedding adds 3% over the track alone (ratio 0.97), and about 0.05 km over a straight line on the benchmark.
- **Turns are the weakest airborne case,** above all turns that have not started yet. The embedding helps turning aircraft less than others (5-minute ratio 0.84 against 0.73 for all flights, 0.93 at Honolulu). At 5 minutes, half of the aircraft about to turn are still off by more than 6 km.
- **Straight flight at Boston, 5 minutes ahead,** is 15% worse than a straight line (pooled over the three held-out airports it is 4% better).
- **Arrivals 15 minutes ahead:** the embedding makes them worse (ratio 1.12).
- **Aircraft on the ground at Honolulu:** the embedding makes 5-minute forecasts worse (ratio 1.34). Pooled over the three airports it now helps (0.77).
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
- **The released checkpoint is the final step, 16,000.** The first weights were step 2,000, picked by a rule fixed before training (a count probe plus a quick motion readout on validation days of the trained regions), where the final step scored within 0.5% of it. On the official held-out tests the final step was clearly better: motion ratio 0.733 against 0.834, counts 0.282 against 0.230, and lower error on the benchmark at every horizon. From the next model on, the final checkpoint is always scored beside the rule's pick. Step 2,000 stays available as revision `step-2000`.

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
| round 2 D, step 16,000 | 25 Dec 2026 | Final checkpoint of the same run. Held-out motion 0.733, counts 0.282, benchmark on seven unseen airports. Tags `step-2000` and `step-16000` |
| (same weights) | 27 Dec 2026 | Renamed from Skywatch-1 to Airspace-JEPA. Weights and tags unchanged |

## License

- **Weights:** released as a research preview. No formal license text has been published yet. To ask about a specific use, open a [discussion](https://huggingface.co/vselvarajijay/Airspace-JEPA/discussions).
- **Code on GitHub:** [Apache-2.0](https://github.com/vselvarajijay/skywatch/blob/main/LICENSE).
- **Data:** contains information from adsb.lol, which is made available under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). METAR observations courtesy of the Iowa Environmental Mesonet, Iowa State University. See `LICENSE-DATA.txt`.

## Citation

```bibtex
@misc{airspacejepa_2026,
  title  = {Airspace-JEPA: a JEPA world model of terminal airspace (research preview)},
  author = {vselvarajijay},
  year   = {2026},
  url    = {https://huggingface.co/vselvarajijay/Airspace-JEPA}
}
```

---

<sub>This card is published from [`hub/model/README.md`](https://github.com/vselvarajijay/skywatch/blob/main/hub/model/README.md) on GitHub; edit it there.</sub>
