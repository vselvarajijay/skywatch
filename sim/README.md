# OpenFlightPath

> **In Skywatch.** This folder is the browser flight replay from
> [flight-path-sim](https://github.com/vselvarajijay/flight-path-sim), served with the project site at
> [vselvarajijay.github.io/skywatch/sim/](https://vselvarajijay.github.io/skywatch/sim/). It is the starting point
> for visualising Skywatch-1 evaluations: forecasts and actual paths on a top-down map. The 77 MB observation
> archive (`bay-airspace-data.zip`) is not kept here; the Pages workflow fetches it, and you can download it
> from the [source repository](https://github.com/vselvarajijay/flight-path-sim) to rebuild the page. Commands
> below run from this folder.

OpenFlightPath replays recorded aircraft and airport surface movements in San Francisco Bay and at Washington Dulles. The recording menu switches between two December 13 afternoon sessions and two six-hour SFO fog recordings, each paired with a clear morning.

## Run the replay

From this folder, run the following command with Python 3.

```sh
python3 -m http.server 8873 --bind 127.0.0.1
```

[Open the replay](http://127.0.0.1:8873/), choose an airport, and press Play. Select an aircraft or its callsign to see its route and follow it. In 3D, hover over an aircraft or landmark and twist two fingers to orbit it. Shift-drag also rotates the view.

Choose a recording using the date menu above the map.

[Open UAL916 Multiview](http://127.0.0.1:8873/ual916.html) for three synchronized cameras on United’s Auckland–San Francisco arrival. Feature a different camera using the arrow in its header. The five-minute edit starts as N77006 turns onto final for runway 28R and ends during rollout. At 5× the sequence runs for one minute. **Clean view** hides playback controls for a screen recording. **Space** plays or pauses, **H** toggles the controls, and **F** toggles full screen.

In **Traffic map**, **Follow UAL916** shows nearby flights and their recorded trails. Choose **SFO surface** to watch the same instant on the airport’s runways and taxiways. Ground aircraft appear in amber and service vehicles in lavender. [Feature the airport at 7:36:50 am](http://127.0.0.1:8873/ual916.html?feature=map&map=surface&t=2210) to see the service vehicles moving while UAL916 is on final.

[Open the 3D SFO fog profile at 8:45 am](http://127.0.0.1:8873/index.html?recording=fog&severity=dense&airport=SFO&view=fog-profile&t=6300&speed=120). From either fog recording or the fog/clear comparison, choose **View fog in 3D** to keep the current replay time. Tilt to 90° for a side view, or back off a few degrees to see the runways and hills through the bank. A 737 crew on final for the 28s reported a 500 ft cloud top at this point in the December recording. [Archived pilot report](https://mesonet.agron.iastate.edu/p.php?pid=202412181600-KMSC-UBUS01-PIREP).

| Recording | What to look for |
| --- | --- |
| [SFO · dense December fog and a clear August morning](http://127.0.0.1:8873/index.html?recording=fog&severity=dense&compare=clear&airport=SFO&t=3360&speed=300) | At 7:56 am on December 18, 2024, SFO reported less than ¼ mile visibility and a runway 28R visual range of 600–1,000 ft. On August 20, 2025, visibility held at 10 miles. Both days play from 7 am to 1 pm local time. [Join United 858 on final for runway 28R at 8:00 am](http://127.0.0.1:8873/index.html?recording=fog&severity=dense&airport=SFO&view=surface&track=a2e014&t=3622&camera=cockpit&speed=1). |
| [SFO · fog and clear mornings side by side](http://127.0.0.1:8873/index.html?recording=fog&compare=clear&airport=SFO&t=2220&speed=300) | Compare November 9, 2026 and June 23, 2025. Both are Mondays. One clock plays the two 7 am–1 pm local recordings, with separate flights, satellite scans and airport visibility readings. At 7:37 am visibility was below ¼ mile on the foggy day and 10 miles on the clear day. |
| [SFO fog · November 9, 7 am–1 pm PST](http://127.0.0.1:8873/index.html?recording=fog&airport=SFO&view=airport&t=2220&speed=300) | At 7:37 am KSFO reported visibility below ¼ mile. At 12:56 pm it reported 10 miles. Select a visibility reading to jump between reports, or play at 300× to see all six hours in 72 seconds. Satellite cloud observations update roughly every 15 minutes. [Fly UAL246 on final in the fog](http://127.0.0.1:8873/index.html?recording=fog&airport=SFO&view=surface&track=aa3b05&t=4771&camera=cockpit&speed=1). |
| [Dulles · December 13, noon–3 pm EST](http://127.0.0.1:8873/index.html?airport=IAD&view=iad-terminal&t=2510) | Follow an original mobile lounge on either simulated shuttle route, or [inspect the twin-pylon Plane-Mate](http://127.0.0.1:8873/index.html?airport=IAD&view=surface&t=2510&lounge=plane-mate) shown parked by International Arrivals. Recorded aircraft and ADS-B surface vehicles use the same timeline. |
| [San Francisco Bay · December 13, noon–3 pm PST](http://127.0.0.1:8873/index.html?view=surface&airport=SFO) | Search for an aircraft, select its callsign, then switch between the map, cockpit and chase cameras. [See Coast Guard helicopter C6556 from the side](http://127.0.0.1:8873/index.html?airport=SFO&view=surface&track=ae268e&t=5770&inspect=side). |

The checkout includes the runnable page, detailed building tiles, and an [observation archive](bay-airspace-data.zip). The [data guide](data/README.md) describes the sources, timestamps, coverage and licenses.

Select a flight, then choose **Cockpit view** to look ahead along its recorded track or **Chase view** to ride behind the aircraft. Nearby recorded aircraft appear at their relative positions. Use **Map view** to return at the same replay time. The view banks with the aircraft, and the horizon, pitch ladder, flight-path marker and runway outline stay fixed to the world. Choose **Deck** for a primary flight display, a navigation display with terrain and nearby traffic, and a vertical profile of the next three minutes. [Fly DLH454 down final to runway 28L](http://127.0.0.1:8873/index.html?view=surface&airport=SFO&track=3c6703&t=2011&camera=cockpit&speed=1), or [take the glass deck around downtown](http://127.0.0.1:8873/index.html?view=surface&airport=SFO&track=a8d252&t=8190&camera=cockpit&speed=1&panel=deck).

| Control | Action |
| --- | --- |
| Drag, double-click or **C** | Look around, or orbit the aircraft in chase view, then recenter |
| **I** | Switch between the HUD and the glass deck |
| **V** | Switch between cockpit and chase |
| **P** | Show the recorded path ahead |
| **M** | Turn synthesized airflow sound on or off |
| **F** | Fill the screen; scroll to zoom |
| **Space** | Play or pause |

The cockpit shows ground speed, reported altitude, true track, and vertical speed calculated from up to 20 seconds of airborne altitude reports. Pitch is estimated from flight-path angle, bank from speed and turn rate, and load factor from bank. Instruments with insufficient observations show a dash.

ADS-B reports pressure altitude. In the Bay recording the flight cameras correct it with the nearest archived altimeter setting before placing aircraft over the terrain. The correction is about 370 ft on December 13. **MSL** and **HGT** show the corrected height above sea level and above the terrain; the altitude tape keeps the reported value. The three-degree approach reference, runway paint and PAPI are drawn from runway thresholds. They are not recorded signals or a survey of the airport's lighting.

The sky, sun, water, terrain color and fog are rendered with WebGL 2. Sun position follows the recording's date and time, high cloud follows the station reports, and the fog deck uses the satellite and pilot-reported tops. Vegetation, rooftops and waves are procedural. At Dulles the ground around the field is the Virginia aerial survey with its tones restored and colors estimated. Settlement and night lights beyond it are estimated from the density of mapped major roads, because the archived night-light survey covers only the Bay. [Fly UAL988 down final to Dulles runway 19L](http://127.0.0.1:8873/index.html?airport=IAD&view=surface&track=a290f3&t=7960&camera=cockpit&speed=1). Without hardware WebGL 2 the replay uses its original CPU renderer.

Select **Inspect aircraft** in a flight's detail card to orbit its exterior or open **Cutaway**. Scroll or pinch to zoom. Close the inspection to return to the replay. The same type model appears in chase view and on the map when the wingspan is large enough to resolve. Cabin layouts and paint schemes are representative. [Inspect the A350 on the SFO approach](http://127.0.0.1:8873/index.html?view=surface&airport=SFO&track=3c6703&t=2011&inspect=cutaway).

Cockpit and chase views show city buildings, airport terminals, SFO's control tower and masts, and the Golden Gate and Bay bridges. In **Layers**, use **City and airport buildings** and **Bridge structures** to control what appears in flight. Bridge lamps and building windows follow the night-light setting. Detailed city footprints load near the aircraft, with an embedded skyline available offline. [Fly past the Golden Gate](http://127.0.0.1:8873/index.html?view=surface&airport=SFO&track=a8d8bb&t=10148&camera=cockpit&speed=1).

Under **Map area**, select **Twin Peaks** to orbit the winding streets and hills, or **Downtown Oakland** to see the city around Lake Merritt. The central Bay uses roughly 30 m terrain samples. Mapped building parts and height measurements supply detail where the sources cover it. **Layers → Hills and elevation** switches between the terrain and a flat map. [Twin Peaks](http://127.0.0.1:8873/index.html?view=twin-peaks) · [Downtown Oakland](http://127.0.0.1:8873/index.html?view=oakland).

## Develop

Edit the JavaScript, CSS and HTML templates in [src](src/). Rebuild the main page from the checked-in replay data with Python 3.

```sh
python3 src/build.py
```

The build runs offline using the Python standard library. It embeds a small WebAssembly module that draws terrain in the cockpit and chase cameras. The replay uses its JavaScript terrain renderer while the module starts or when WebAssembly is unavailable. If you edit [the terrain kernel](native/flight-terrain.c), rebuild the module with `native/build.sh` (Clang and wasm-ld), then rebuild the page.

The [regression tests](tests/README.md) exercise the replay in Chromium and WebKit.

The [data preparation tools](tools/README.md) cover the upstream flight, weather and scenery processing. Run `python3 tools/prepare.py` to list the available stages.
