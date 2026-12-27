# Skywatch Sim

Fly along with recorded San Francisco Bay flights from three views at once: **top down**, **cockpit** and **chase**.
Each view draws the path the aircraft flew in white and the positions
[Airspace-JEPA](https://huggingface.co/vselvarajijay/Airspace-JEPA) predicted in pink.

**[Open Skywatch Sim](https://vselvarajijay.github.io/skywatch/sim/)**

- Pick a flight from the menu, or click any aircraft in the top-down view.
- **Predict ahead** sets how far ahead to look: 1, 5, 10 or 15 minutes.
- **Compare step 2,000** adds, in violet, what the first public weights predicted for the same moment.
- Drag to look around or to move the map, scroll to zoom, double-click to reset.
- Arrange the views as you like: drag the bars between them to resize, drag the bar below them to make them all taller,
  drag a view by its name onto another to swap them, or click the name of a small view to make it the large one. The
  ✕ on a view hides it, and the buttons with its name at the top bring it back. The other buttons there put the large view left, right or on top, or all three side by side. The browser remembers it.
- Under the views, each predicted position is marked right (within 3 nm) or wrong by its distance to where the aircraft really was at that minute, numbered on the white line.
- Space plays or pauses; the arrow keys step 30 seconds.

## What it shows

The recording is 13 December 2026, noon to 3 pm Pacific. The model makes a new forecast for every airborne aircraft
each minute, from the reports it had by then. The day was kept out of training, but the Bay Area was a training
region; the [airspace replay](https://vselvarajijay.github.io/skywatch/#replay) has airports the model never saw.

The model gives positions at 1, 2, 5, 10 and 15 minutes. It does not give a
path between them, so they are drawn as spots and not joined. Predicted heights are shifted so that each forecast starts at the height the scenery puts the aircraft at. Aircraft pitch
and bank are estimated from the recorded track.

## Run it

```sh
cd sim
python3 -m http.server 8873 --bind 127.0.0.1        # then open http://127.0.0.1:8873/
```

## Files

| | |
| --- | --- |
| `index.html`, `src/skywatch-sim.js`, `src/skywatch-sim.css` | the page: clock, flights, cameras and controls |
| `src/skywatch-engine.js` | paints the three views, the path flown and the predicted positions |
| `engine.html` | the built engine, with the recording and scenery inside; loaded in a hidden frame |
| `data/skywatch-forecasts.json` | the forecasts of the current weights (step 16,000), written by [`scripts/build_sim_forecasts.py`](../scripts/build_sim_forecasts.py) |
| `data/skywatch-forecasts-step-2000.json` | the same from the first public weights (`--revision step-2000`) |
| `city-buildings/` | detailed building tiles, loaded near the aircraft |
| everything else | [OpenFlightPath](OPENFLIGHTPATH.md), the flight replay the engine comes from, with its data tools |

## Develop

After changing anything in `src/` other than `skywatch-sim.js` and `skywatch-sim.css`, rebuild the engine. The build
needs a 77 MB observation archive that is not kept in this repository:

```sh
curl -fLO https://github.com/vselvarajijay/flight-path-sim/raw/a5a2f993cae987acbc6240a85b8c5180a7ff7c0a/bay-airspace-data.zip
echo "a55738a3fcbd6b964521f9f134a126d894c3aa6b8202f555494ed073e96eaf2f  bay-airspace-data.zip" | sha256sum -c -
python3 src/build.py
```

The [tests](tests/README.md) drive the page in a browser.

Traffic is from [adsb.lol](https://www.adsb.lol/) under the [ODbL 1.0](data/ODbL-1.0.txt). The
[data guide](data/README.md) lists every source and its licence.
