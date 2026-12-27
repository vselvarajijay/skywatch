# Replay regression tests

Run these commands from the repository root with Python 3 and Node.js 20 or newer.

```sh
npm ci --prefix tests
cd tests
npx playwright-core install chromium webkit
python3 run.py
```

On Linux, `npx playwright-core install --with-deps chromium webkit` also installs the browser system libraries. The runner serves the checked-out replay on an available loopback port and closes the server when the suite finishes.

`skywatch-sim.cjs` and `skywatch-sim-layout.cjs` cover Skywatch Sim. The others cover the original replay, which the runner builds first; that needs `bay-airspace-data.zip` (see the [README](../README.md#develop)).

Those tests exercise recorded-flight search and follow, report gaps, SFO departures, route details, current airport weather, and the ground-to-air handoff. Scenery checks pick elevated structures, runway surfaces, airport labels and terrain. Gesture checks measure screen-space drift with moving aircraft, two touch contacts, callsigns, camera follow, and a 90° camera tilt. Chromium and WebKit receive simulated input. The camera math test also runs independently with `node orbit-math.cjs`.

For the December 13 data archive alone, run `python3 archive.py` from this directory. It verifies CSV coordinates, time bounds and record counts against the published inventory and checks every archived file’s CRC.
