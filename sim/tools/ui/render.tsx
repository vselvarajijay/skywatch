// Render the controls once. The replay's existing listeners own their live state.
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { writeFileSync } from "node:fs"
import { Button } from "./components/button"
import { Card } from "./components/card"
import { NativeSelect, NativeSelectOption } from "./components/native-select"

const controls = {
  recording: <NativeSelect size="sm" id="bf-recording" aria-label="Recording">
    <NativeSelectOption value="bay">Dec 13, 2026 · Bay airspace</NativeSelectOption>
    <NativeSelectOption value="fog">Nov 9, 2026 · SFO fog</NativeSelectOption>
    <NativeSelectOption value="dense">Dec 18, 2024 · SFO dense fog</NativeSelectOption>
    <NativeSelectOption value="compare">SFO · Fog vs. clear</NativeSelectOption>
    <NativeSelectOption value="iad">Dec 13, 2026 · Dulles</NativeSelectOption>
  </NativeSelect>,
  fog_action: <Button type="button" variant="outline" size="xs" />,
  airport: <NativeSelect size="sm" id="bf-airport" />,
  extent: <NativeSelect size="sm" id="bf-extent">
    <NativeSelectOption value="core">Central Bay</NativeSelectOption>
    <NativeSelectOption value="region">Nine counties</NativeSelectOption>
    <NativeSelectOption value="airport">Airport approaches</NativeSelectOption>
    <NativeSelectOption value="surface">Airfield detail</NativeSelectOption>
  </NativeSelect>,
  inspect: <NativeSelect size="sm" id="bf-inspect"><NativeSelectOption value="">Inspect traffic</NativeSelectOption></NativeSelect>,
  speed: <NativeSelect size="sm" id="bf-speed" className="at-speed" aria-label="Playback speed" defaultValue="60">
    {[1,5,10,30,60,120].map(rate => <NativeSelectOption key={rate} value={rate}>{rate}×</NativeSelectOption>)}
  </NativeSelect>,
  camera: <NativeSelect size="sm" id="bf-camera-mode">
    <NativeSelectOption value="map">Map view</NativeSelectOption>
    <NativeSelectOption value="cockpit">Cockpit view</NativeSelectOption>
    <NativeSelectOption value="chase">Chase view</NativeSelectOption>
  </NativeSelect>,
  dimensions: <div className="at-dims" role="group" aria-label="Map dimension">
    <Button type="button" id="bf-2d" variant="ghost" size="xs" aria-pressed="true">2D</Button>
    <Button type="button" id="bf-3d" variant="ghost" size="xs" aria-pressed="false">3D</Button>
  </div>,
  play: <Button type="button" id="bf-play" size="icon" className="at-play" aria-label="Play replay" aria-pressed="false" disabled>
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path className="play" d="M6 3.7a.8.8 0 0 1 1.2-.7l10 6.4a.7.7 0 0 1 0 1.2L7.2 17a.8.8 0 0 1-1.2-.7z"/>
      <path className="pause" d="M5 3h3.6v14H5zm6.4 0H15v14h-3.6z"/>
    </svg>
  </Button>,
  flight_views: <div id="bf-camera-options" className="pilot-options" role="group" aria-label="Aircraft view" hidden>
    <Button type="button" data-camera="map" variant="ghost" size="xs" aria-pressed="true">Map</Button>
    <Button type="button" data-camera="cockpit" variant="ghost" size="xs" aria-pressed="false">Cockpit view</Button>
    <Button type="button" data-camera="chase" variant="ghost" size="xs" aria-pressed="false" title="Third-person view behind the aircraft">Chase view</Button>
  </div>,
  studio_modes: <div className="aircraft-modes" role="group" aria-label="Model view">
    <Button type="button" id="bf-aircraft-exterior" variant="ghost" size="sm" aria-pressed="true">Exterior</Button>
    <Button type="button" id="bf-aircraft-cutaway" variant="ghost" size="sm" aria-pressed="false">Cutaway</Button>
  </div>,
  studio_side: <Button type="button" id="bf-aircraft-side" variant="outline" size="sm" className="aircraft-side-view" aria-controls="bf-aircraft-studio">Side view</Button>,
  iad_transit: <Card id="bf-iad-transit" role="region" aria-labelledby="bf-iad-transit-title" className="gap-0" hidden>
    <header>
      <div className="iad-lounge-icon" aria-hidden="true"><svg viewBox="0 0 36 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 6h32v10H2zM4 7v4h28V7M10 7v4m7-4v4m7-4v4M4 17h28"/><circle cx="8" cy="18" r="2"/><circle cx="28" cy="18" r="2"/></svg></div>
      <div><h2 id="bf-iad-transit-title">Mobile lounges</h2><small>Simulated passenger service</small></div>
    </header>
    <div id="bf-iad-services"></div>
    <Button type="button" variant="outline" size="sm" id="bf-iad-planemate" aria-pressed="false" title="View the twin-pylon Plane-Mate parked on the International Arrivals apron">View Plane-Mate</Button>
    <div id="bf-iad-lounge-detail" hidden><b id="bf-iad-lounge-name"></b><span id="bf-iad-lounge-state"></span></div>
  </Card>,
  route_action: <Button type="button" variant="outline" size="sm" aria-pressed="false" />,
  search_action: <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" aria-label="Search airports and traffic" />,
}
const html = Object.fromEntries(Object.entries(controls).map(([key,element]) => [key, renderToStaticMarkup(element)]))
writeFileSync(new URL("../../src/shadcn-controls.json", import.meta.url), JSON.stringify(html, null, 2) + "\n")
