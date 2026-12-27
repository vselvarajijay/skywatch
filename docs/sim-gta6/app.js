/* The 3D airport page: recorded flights over real ground, chased by the camera, with Airspace-JEPA's predictions.
   The model gives positions at 1, 2, 5, 10 and 15 minutes, not a path, so spots are never joined. Each minute brings a
   new forecast from the aircraft's real position. Each spot is compared with where the aircraft really was at that
   same time, marked on the path flown.
   Flights: ../assets/replay (scripts/build_replay.py). Ground: ../assets/scenery (scripts/build_scenery.py). */
import { createFlightScene, sampleTrack, LOOKS } from './scene.js';
import { atlas, livery, COLUMNS, ROWS } from './liveries.js';
import { sizeOf, model } from './aircraft.js';
import { slopes, level, lights } from './runways.js';
import { sunAt, noon, falls } from './sun.js';
import { plan, height, state, grounded } from './procedures.js';

const $ = (id) => document.getElementById(id);
const PLACES = { sea: 'Seattle', bos: 'Boston', hnl: 'Honolulu', bay_area: 'San Francisco' };
const TRAINED = ['bay_area'];                               // a training region, shown on days kept out of training; the others are held out whole
const STARS = { sea: ['DAL1045', 3600] };                    // where to begin: a flight past the skyline, seconds into the hour
const NAMES = { actual: 'Actual', golden: 'Golden hour', dusk: 'Dusk', night: 'Night', day: 'Day' };
const MIN = [1, 2, 5, 10, 15], LEAD = MIN.map((m) => m * 60 - 10);     // seconds after the cutoff of each horizon
const SPEEDS = [1, 4, 15, 30], FT = 0.3048, NM = 1852, VIOLET = [.75, .5, 2.1];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, small = Math.min(screen.width, screen.height) < 700;
const query = new URLSearchParams(location.search);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

const canvas = $('c');
const say = (text) => { $('msg').hidden = !text; $('msg').textContent = text || ''; };
let scene;
try { scene = createFlightScene(canvas, { skySize: small ? 1024 : 2048, reach: small ? .6 : 1 }); }
catch (e) { say('This view needs WebGL 2 with HDR colour. Try a current desktop or phone browser.'); throw e; }
canvas.addEventListener('webglcontextlost', () => { stopped = true; say('The graphics driver stopped this view. Reload the page to start again.'); });

const liveries = atlas(), HOME = .32;                        // the camera starts a little to one side, so that the tail shows
scene.setLiveries({ canvas: liveries.canvas, columns: COLUMNS, rows: ROWS });
let D = null, G = null, hour = null, plane = null, T = 0, clock = 0, playing = !still, speed = 4, look = NAMES[query.get('look')] ? query.get('look') : 'actual';
const FARTHEST = 250000;                       // metres from the aircraft: the whole map, 200 km across, in one view
let range = 0;
const zoomed = (z) => clamp(z, .5, FARTHEST / base());
let yaw = HOME, lift = 0, zoom = 1, camH = null, picked = null, traffic = [], shown = null, compare = query.has('compare'), wide = true, span = 0, stopped = false;

/* ---------- the ground ---------- */
const get = async (path, as) => { const r = await fetch(new URL(`../assets/${path}`, import.meta.url)); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r[as](); };
const pixels = (im, n) => { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, n, n); return g; };
async function heights(path, [e, n, side]) {               // metres above the sea; below 0 is water
  const im = await createImageBitmap(await get(path, 'blob'), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), N = im.width;
  const d = pixels(im, N).getImageData(0, 0, N, N).data, height = new Float32Array(N * N), lake = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) { height[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 5 - 100; lake[i] = d[i * 4 + 2] > 127 ? 1 : 0; }
  return { n: N, height, lake, box: [(e - side / 2) * 1000, -(n + side / 2) * 1000, side * 1000] };
}
const image = async (path, n) => createImageBitmap(await get(path, 'blob'), small ? { resizeWidth: n, resizeHeight: n, resizeQuality: 'high' } : {});
function sample(g, x, z) {
  const u = clamp((x - g.box[0]) / g.box[2] * g.n - .5, 0, g.n - 1.001), v = clamp((z - g.box[1]) / g.box[2] * g.n - .5, 0, g.n - 1.001);
  const i = u | 0, j = v | 0, a = u - i, b = v - j, h = g.height, o = j * g.n + i;
  return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + g.n] * (1 - a) + h[o + g.n + 1] * a) * b;
}
const inBox = (g, x, z) => x > g.box[0] && z > g.box[1] && x < g.box[0] + g.box[2] && z < g.box[1] + g.box[2];
const groundAt = (g, x, z) => inBox(g.mid, x, z) ? sample(g.mid, x, z) : inBox(g.far, x, z) ? sample(g.far, x, z) : -60;

const NEWER = { sea: { 2: [356 * FT, 415 * FT] } };          // built after the height survey: the published height of its two ends
async function loadGround(region) {
  const at = `scenery/${region}/`, info = await get(at + 'scene.json', 'json');
  const [mid, far, near, midPhoto, farPhoto, bin] = await Promise.all([heights(at + 'height.webp', info.mid), heights(at + 'far-height.webp', info.far),
    image(at + 'near.webp', 2048), image(at + 'mid.webp', 2048), image(at + 'far.webp', 1024), get(at + 'objects.bin', 'arrayBuffer')]);
  // the runways first: everything else stands on the ground they are laid in
  const runways = [...new Map(info.runways.map(([x0, y0, x1, y1]) => [[Math.round((x0 + x1) / 100), Math.round((y0 + y1) / 100)].join(), [x0, -y0, x1, -y1]])).values()];
  const strips = slopes(runways, (x, z) => sample(mid, x, z), NEWER[region]); level(mid, strips);
  const [e, n, side] = info.near;
  const g = { ref: info.ref, mid, far, near: [(e - side / 2) * 1000, -(n + side / 2) * 1000, side * 1000], photos: [near, midPhoto, farPhoto] };
  const closeUp = info.close || [], streets = closeUp.map(({ square: [e, n, side] }) => ({ box: [(e - side / 2) * 1000, -(n + side / 2) * 1000, side * 1000], sum: new Float32Array(1024 * 1024) }));
  const raw = new Int16Array(bin), lamps = [], glow = new Float32Array(512 * 512);
  g.buildings = new Float32Array(info.buildings * 8);
  for (let i = 0; i < info.buildings; i++) {
    const [x, y, w, d, h, rot] = raw.subarray(i * 6, i * 6 + 6);                 // a little below ground, so none floats on a slope
    g.buildings.set([x, Math.max(0, groundAt(g, x, -y)) - 4, -y, rot / 100, w, h / 10 + 4, d, (i * .61803) % 1 * .99 + .001], i * 8);
  }
  const lamp = (x, y, z, kind) => {
    lamps.push(x, y, z, kind);
    if (kind > 5) return;
    const u = Math.floor((x - mid.box[0]) / mid.box[2] * 512), v = Math.floor((z - mid.box[1]) / mid.box[2] * 512);
    if (u >= 0 && v >= 0 && u < 512 && v < 512) glow[v * 512 + u] += kind < 2 ? 1.5 : 1;
    for (const s of streets) { const i = Math.floor((x - s.box[0]) / s.box[2] * 1024), j = Math.floor((z - s.box[1]) / s.box[2] * 1024); if (i >= 0 && j >= 0 && i < 1024 && j < 1024) s.sum[j * 1024 + i] += kind < 3 ? 5 : 3.5; }
  };
  for (let i = 0, o = info.buildings * 6; i < info.lights; i++, o += 3) { const x = raw[o] * 2, z = -raw[o + 1] * 2; lamp(x, Math.max(0, groundAt(g, x, z)) + (raw[o + 2] > 5 ? 1 : 9), z, raw[o + 2]); }
  g.shapes = closeUp.length ? solids(new Int16Array(await get(at + 'shapes.bin', 'arrayBuffer')), closeUp, lamps) : [];
  g.runways = runways; for (const v of lights(strips)) lamps.push(v);
  bridges(g, info.bridges, lamp, region);
  for (const w of info.wheels || []) wheel(g, w, lamps);
  g.lamps = new Float32Array(lamps);
  g.close = streets.map((s, i) => ({ box: s.box, path: `${at}detail-${i}.webp`, glow: { n: 1024, data: blur(s.sum, 1024) } }));
  g.glow = { n: 512, data: blur(glow, 512) };
  g.roads = info.roads.map((r) => road(g, r)).filter((r) => r.length > 200);
  g.boats = boats(g);
  g.map = [[farPhoto, far, 512], [midPhoto, mid, 1024]].map(([im, h, size]) => paint(im, h, size));
  return g;
}
// VERT: a vertex of a true building shape is position, normal, metres along the wall, metres above ground, color, height, seed.
// The color is -1 minus RGB 5-5-5, or 1 for none; a seed of 5 or more marks a landmark lit from below.
function solids(d, squares, lamps) {
  const out = [], tops = []; let at = 0;
  for (const { square: [e, n], values } of squares) {
    const v = [];
    for (const end = at + values; at < end;) {
      const [nr, nt, ground, base, eaves, top, color, style] = d.subarray(at, at + 8); at += 8;
      const rings = [], all = [], look = [color < 0 ? 1 : -1 - color, (top - ground) / 10, style ? 5 : (Math.abs(d[at + 1] * .0137 + d[at + 2] * .0291) % 1) * .99 + .001];
      for (let r = 0; r < nr; r++) { const c = d[at++], ring = []; for (let i = 0; i < c; i++, at += 2) ring.push([e * 1000 + d[at] / 10, -(n * 1000 + d[at + 1] / 10)]); rings.push(ring); all.push(...ring); }
      const put = (p, y, nx, ny, nz, u) => v.push(p[0], y / 10, p[1], nx, ny, nz, u, (y - ground) / 10, ...look);
      for (const ring of rings) for (let i = 0, u = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
        put(a, base, nx, 0, nz, u); put(b, base, nx, 0, nz, u + L); put(b, eaves, nx, 0, nz, u + L); put(a, base, nx, 0, nz, u); put(b, eaves, nx, 0, nz, u + L); put(a, eaves, nx, 0, nz, u); u += L;
      }
      const m = [0, 1].map((k) => rings[0].reduce((s, p) => s + p[k], 0) / rings[0].length);
      if (top > eaves) for (let i = 0; i < rings[0].length; i++) { const a = rings[0][i], b = rings[0][(i + 1) % rings[0].length]; for (const [p, y] of [[a, eaves], [b, eaves], [m, top]]) put(p, y, 0, 1, 0, 0); }
      else for (let i = 0; i < nt * 3; i++) put(all[d[at + i]], top, 0, 1, 0, 0);
      at += nt * 3;
      if (top - ground > 1100) tops.push([m[0], top / 10 + 3, m[1]]);
      if (base > ground) for (let i = 0; i < nt * 3; i++) put(all[d[at - nt * 3 + i]], base, 0, -1, 0, 0);
    }
    out.push(new Float32Array(v));
  }
  for (const p of tops) if (!tops.some((q) => q[1] > p[1] && Math.hypot(q[0] - p[0], q[2] - p[2]) < 45)) lamps.push(...p, 12);     // red lights on the tallest
  return out;
}
function wheel(g, [x, y, r, bearing], lamps) {              // an observation wheel: rim, spokes, legs, and colored lights
  const ux = Math.sin(bearing), uz = -Math.cos(bearing), base = Math.max(1, groundAt(g, x, -y)), hub = base + r + 3, c = [.8, .8, .82];
  const on = (a, k, o) => [x + ux * Math.cos(a) * k - uz * o, hub + Math.sin(a) * k, -y + uz * Math.cos(a) * k + ux * o];
  for (const o of [-1.5, 1.5]) {
    for (let i = 0; i < 42; i++) { const a = i / 42 * Math.PI * 2, b = (i + 1) / 42 * Math.PI * 2; g.cables.push({ a: on(a, r, o), b: on(b, r, o), c }); if (i % 2) { g.cables.push({ a: on(a, 1, o), b: on(a, r, o), c }); for (const k of [.4, .7]) lamps.push(...on(a, r * k, o), 13); } lamps.push(...on(a, r, o), 13); }
    for (const s of [-1, 1]) g.cables.push({ a: on(0, 0, o), b: [x + ux * s * 11 - uz * o * 3, base, -y + uz * s * 11 + ux * o * 3], c });
  }
}
function blur(a, n) {                                       // street light seen from afar: a soft map of where the lamps are
  let b = new Float32Array(n * n);
  for (let pass = 0; pass < 2; pass++) for (const step of [1, n]) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const o = step === 1 ? j * n + i : i * n + j; let s = 0;
      for (let k = -2; k <= 2; k++) s += i + k < 0 || i + k >= n ? 0 : a[o + k * step];
      b[o] = s / 5;
    }
    [a, b] = [b, a];
  }
  return Uint8Array.from(a, (v) => 255 * (1 - Math.exp(-v * .8)));
}
function bridges(g, list, lamp, region) {
  g.structures = []; g.cables = [];
  for (const b of list) {
    const p = []; for (let i = 0; i < b.line.length; i += 2) p.push([b.line[i], -b.line[i + 1]]);
    const cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const L = cum[cum.length - 1], ramp = Math.min(700, L * .35);
    const on = (s) => { let i = 1; while (i < p.length - 1 && cum[i] < s) i++; const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), a = p[i - 1], c = p[i]; return [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f, Math.atan2(c[1] - a[1], c[0] - a[0])]; };
    const ends = [0, L].map((s) => { const q = on(s); return Math.max(2, groundAt(g, q[0], q[1])); });
    const deck = (s) => { const q = on(s), k = Math.min(1, Math.min(s, L - s) / ramp), e = s < L / 2 ? ends[0] : ends[1], u = k * k * (3 - 2 * k); return Math.max(e + (Math.max(b.deck, e) - e) * u, groundAt(g, q[0], q[1]) + 1); };
    const n = Math.ceil(L / 25);
    for (let i = 0; i < n; i++) {
      const s = (i + .5) / n * L, [x, z, rot] = on(s), y = deck(s);
      g.structures.push({ x, y: y - 3, z, rot, w: L / n + 2, h: 3, d: b.wide, kind: 2 });
      if (!b.towers && i % 3 === 1 && y > 6) g.structures.push({ x, y: -2, z, rot, w: 4, h: y, d: b.wide * .7, kind: 2 });
      if (i % 2) for (const o of [-1, 1]) lamp(x - Math.sin(rot) * o * b.wide / 2, y + 9, z + Math.cos(rot) * o * b.wide / 2, 0);
    }
    if (!b.towers) continue;
    const gate = region === 'bay_area' && p[0][0] < -5000 && L < 4000, top = b.top, color = gate ? [.6, .13, .07] : [.55, .56, .6];     // the Golden Gate is orange
    const side = (s, y, o) => { const [x, z, rot] = on(clamp(s, 0, L)); return [x - Math.sin(rot) * o * b.wide / 2, y, z + Math.cos(rot) * o * b.wide / 2]; };
    const at = b.towers.map((f) => f * L);
    for (const s of at) {
      const [, , rot] = on(s), y = deck(s);
      for (const o of [-1, 1]) { const q = side(s, 0, o * 1.1); g.structures.push({ x: q[0], y: -2, z: q[2], rot, w: 9, h: top + 2, d: 7, kind: gate ? 4 : 2 }); }
      for (const h of [.25, .55, .95]) { const q = side(s, 0, 0); g.structures.push({ x: q[0], y: y + (top - y) * h, z: q[2], rot, w: 6, h: 7, d: b.wide * 1.1, kind: gate ? 4 : 2 }); }
    }
    // main cables, hung between the towers and down to the deck beyond them
    const gap = at.length > 1 ? at[1] - at[0] : 600, stops = [Math.max(0, at[0] - gap * .4), ...at, Math.min(L, at[at.length - 1] + gap * .4)];
    for (const o of [-1, 1]) for (let i = 1; i < stops.length; i++) {
      const s0 = stops[i - 1], s1 = stops[i], y0 = i === 1 ? deck(s0) : top, y1 = i === stops.length - 1 ? deck(s1) : top, N = 16; let q = side(s0, y0, o * 1.1);
      for (let k = 1; k <= N; k++) {
        const f = k / N, s = s0 + (s1 - s0) * f, d = deck(s), sag = (y0 === y1 ? top - d - 4 : (top - d) * .25) * 4 * f * (1 - f), r = side(s, Math.max(d + 1, y0 + (y1 - y0) * f - sag), o * 1.1);
        g.cables.push({ a: q, b: r, c: color }, { a: r, b: side(s, d, o * 1.1), c: color }); q = r;
      }
    }
  }
}
function road(g, flat) {                                    // a motorway as points every 100 m or less, for the moving cars
  const p = []; let s = 0;
  for (let i = 2; i < flat.length; i += 2) {
    const x0 = flat[i - 2], z0 = -flat[i - 1], dx = flat[i] - x0, dz = -flat[i + 1] - z0, L = Math.hypot(dx, dz), n = Math.ceil(L / 100);
    for (let k = 0; k < n; k++) { const x = x0 + dx * k / n, z = z0 + dz * k / n; p.push([x, Math.max(1, groundAt(g, x, z)) + 2.5, z, s + L * k / n, dx / L, dz / L]); }
    s += L;
  }
  const xs = p.map((q) => q[0]), zs = p.map((q) => q[2]);
  return { p, length: s, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
}
function cars(eye) {
  const out = [], reach = 5000;
  for (const r of G.roads) {
    if (eye[0] < r.box[0] - reach || eye[0] > r.box[2] + reach || eye[2] < r.box[1] - reach || eye[2] > r.box[3] + reach) continue;
    const n = Math.floor(r.length / 90);
    for (let k = 0; k < n && out.length < 500; k++) {
      const d = k % 2 ? 1 : -1, s = ((k * 90 + hash(k, 3) * 60 + d * clock * 27) % r.length + r.length) % r.length, q = r.p[Math.min(r.p.length - 1, Math.floor(s / r.length * r.p.length))], f = s - q[3];
      const x = q[0] + q[4] * f - q[5] * 7 * d, z = q[2] + q[5] * f + q[4] * 7 * d, vx = x - eye[0], vz = z - eye[2];
      if (vx * vx + vz * vz > reach * reach) continue;
      out.push({ x, y: q[1], z, c: (vx * q[4] + vz * q[5]) * d > 0 ? [4, .2, .1] : [3, 2.8, 2.3], s: 2.4 });
    }
  }
  return out;
}
function boats(g) {                                         // on open water only, going round slowly
  const out = [];
  for (let i = 0; i < 6000 && out.length < 70; i++) {
    const x = g.near[0] + hash(i, 1) * g.near[2], z = g.near[1] + hash(i, 2) * g.near[2], r = 250 + hash(i, 4) * 300;
    let clear = true; for (let a = 0; a < 16 && clear; a++) clear = groundAt(g, x + Math.cos(a / 2.55) * r, z + Math.sin(a / 2.55) * r) < 0 && groundAt(g, x + Math.cos(a / 2.55) * (r + 150), z + Math.sin(a / 2.55) * (r + 150)) < 0;
    if (clear) out.push({ x, z, r, size: 16 + hash(i, 5) * 34, v: 5 + hash(i, 6) * 6, a: hash(i, 7) * 6.283 });
  }
  return out;
}
function paint(im, h, size) {                               // the round map's ground: the photograph, with plain water
  const g = pixels(im, size), d = g.getImageData(0, 0, size, size), k = h.n / size;
  for (let j = 0, o = 0; j < size; j++) for (let i = 0; i < size; i++, o += 4) {
    const q = Math.floor(j * k) * h.n + Math.floor(i * k), wet = h.height[q] < 0 || h.lake[q];
    if (wet) d.data.set([38, 58, 98, 255], o); else for (let c = 0; c < 3; c++) d.data[o + c] = 34 + d.data[o + c] * .95;
  }
  g.putImageData(d, 0, 0);
  return { canvas: g.canvas, box: h.box };
}

/* ---------- the flights ---------- */
async function loadFlights(region) {
  const [d, old, alt] = await Promise.all(['', '-step-2000', '-altitudes'].map((s) => get(`replay/${region}${s}.json`, 'json')));
  d.hours.forEach((h, n) => {
    for (const t of h.tracks) prepare(t, d.track_step_s);
    const seen = new Map();
    h.forecasts.forEach((row, j) => row.forEach((f, m) => {
      const spots = (p, a) => MIN.map((_, k) => ({ x: p[k * 2] * 10, z: -p[k * 2 + 1] * 10, alt: a[k] * 100 * FT }));
      const p = seen.get(f.i) || { i: f.i, from: h.cutoffs[j], forecasts: new Map() }; seen.set(f.i, p);
      p.to = h.cutoffs[j]; p.forecasts.set(h.cutoffs[j], { new: spots(f.p, alt.current[n][j][m]), old: spots(old.hours[n][j][m], alt.previous[n][j][m]) });
    }));
    for (const p of seen.values()) p.errors = check(h.tracks[p.i], p.forecasts);
    const landed = (t, k) => t.g[k] || (t.a[k] < 20 && d.airports.some((p) => Math.hypot(t.x[k] - p.x, t.y[k] - p.y) < 1000));
    h.planes = [...seen.values()].filter((p) => p.forecasts.size >= 10).map((p) => {
      const t = h.tracks[p.i], up = landed(t, 0), down = landed(t, t.t.length - 1);
      return { ...p, t, name: t.f || t.id.toUpperCase(), group: !/^[A-Z]{3}\d/.test(t.f) ? 'Small and private' : down && !up ? 'Arriving' : up && !down ? 'Departing' : 'Passing through', end: Math.min(p.to + 60, t.end) };
    }).sort((a, b) => a.from - b.from);
    h.errors = new Map(h.cutoffs.map((c) => [c, [...seen.values()].flatMap((p) => p.errors.get(c) || [])]));
  });
  return d;
}
// How far off each forecast for one aircraft was, by the time it was made: for every horizon the distances in nm of the
// current model and step 2,000. Left out: minutes after it was last heard, and those in a silence of more than 90 s,
// where its real position is not known.
function check(t, forecasts) {
  const out = new Map();
  for (const [cut, f] of forecasts) out.set(cut, [LEAD.map((lead, k) => {
    const u = (cut + lead - t.begin) / t.step, i = Math.min(Math.floor(u), t.n - 2);
    if (u < 0 || u > t.n - 1 || i < 0 || t.quiet[i]) return null;
    const x = t.sx[i] + (t.sx[i + 1] - t.sx[i]) * (u - i), z = t.sz[i] + (t.sz[i + 1] - t.sz[i]) * (u - i);
    return [f.new, f.old].map((s) => Math.hypot(s[k].x - x, s[k].z - z) / NM);
  })]);
  return out;
}
const GROUPS = ['Arriving', 'Departing', 'Passing through', 'Small and private'];
function prepare(t, step) {                                 // every sample on the 20 s grid, gaps bridged, altitude steps smoothed
  const k0 = t.t[0], n = t.t[t.t.length - 1] - k0 + 1, x = new Float32Array(n), z = new Float32Array(n), raw = new Float32Array(n), quiet = new Uint8Array(n), down = new Uint8Array(n);
  for (let j = 0; j < t.t.length; j++) {
    const k = t.t[j] - k0, now = [t.x[j] * 10, -t.y[j] * 10, t.a[j] * 100 * FT]; [x[k], z[k], raw[k]] = now; down[k] = t.g[j] ? 1 : 0;
    if (j) { const b = t.t[j - 1] - k0; down.fill(down[b], b + 1, k); if ((k - b) * step > 90) quiet.fill(1, b, k); for (let q = b + 1; q < k; q++) for (const a of [x, z, raw]) a[q] = a[b] + (a[k] - a[b]) * (q - b) / (k - b); }
  }
  const y = raw.map((v, i) => i && i < n - 1 ? (raw[i - 1] + 2 * v + raw[i + 1]) / 4 : v);
  for (let i = 1, a = -1; i < n; i++) { if (!down[i] && down[i - 1]) a = i; if (down[i] && !down[i - 1] && a > 0 && i - a < 3) down.fill(1, a, i); }      // too short to be a flight
  Object.assign(t, { quiet, down, ry: raw, sx: x, sy: y, sz: z, n, begin: k0 * step, end: (k0 + n - 1) * step, step, size: sizeOf(t.ty), paint: liveries.paint[livery(t.f, t.id, t.ty)] });
}
const spline = (a, i, u) => { const n = a.length - 1, p1 = a[i], p2 = a[Math.min(n, i + 1)], p0 = i ? a[i - 1] : 2 * p1 - p2, p3 = i + 2 <= n ? a[i + 2] : 2 * p2 - p1; return p1 + u / 2 * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0))); };
function where(t, s) {                                      // scene position at s seconds into the hour, never below the ground
  const u = clamp((s - t.begin) / t.step, 0, t.n - 1), i = Math.min(t.n - 1, Math.floor(u)), w = u - i, x = spline(t.sx, i, w), z = spline(t.sz, i, w);
  const p = steps(t), stand = Math.max(0, groundAt(G, x, z)) + p.stance;
  return { t: s, x, y: grounded(t, p, s) ? stand : Math.max(height(t, p, s, spline(t.sy, i, w), (q) => { const v = clamp((q - t.begin) / t.step, 0, t.n - 1), j = Math.min(t.n - 1, Math.floor(v)); return spline(t.sy, j, v - j); }), stand), z };
}
// What the crew does during this flight, worked out when it is first seen: see procedures.js. stance is how high the
// aircraft's middle stands above the ground on its wheels.
function steps(t) {
  if (t.steps?.ground === G) return t.steps;
  const m = model(t.ty), stance = -m.low * t.size;
  return t.steps = Object.assign(plan(t, (i) => Math.max(0, groundAt(G, t.sx[i], t.sz[i])) + stance, m.fixed), { ground: G, stance });
}
// The moving parts and lights of an aircraft at p. The controls are worked out from how it moves, in radians and radians
// a second: ailerons roll it, the elevator lifts the nose and holds it up in a turn, the rudder follows the turn. They
// are drawn larger than an airliner's really are in cruise, to be seen from behind.
function crew(t, p, quick, bank = 0, rolling = 0, climb = 0, turn = 0) {
  const k = steps(t), a = state(t, k, T, p.y - Math.max(0, groundAt(G, p.x, p.z)) - k.stance, quick);
  return { ...a, move: [a.gear, a.doors, a.flaps, a.spoilers, Math.tanh(rolling * 16), Math.tanh(climb * 14 + (a.on ? 0 : a.nose * 2.5 + Math.abs(bank) * 1.5)), Math.tanh(turn * 14 + rolling * 5)] };
}
function others() {
  const out = [];
  for (const t of hour.tracks) {
    if (t === plane.t || T < t.begin || T > t.end) continue;
    const a = where(t, T); if (Math.hypot(a.x - lastAt.x, a.z - lastAt.z) > clamp(range * 1.5, 45000, 110000)) continue;
    const e = where(t, Math.min(t.end, T + 2)), b = where(t, Math.max(t.begin, T - 2)), v = Math.hypot(e.x - b.x, e.z - b.z) / 4;
    if (v < 25) { if (t.size > .6 && Math.hypot(a.x - lastAt.x, a.z - lastAt.z) < 6000) out.push({ ...a, t, heading: t.parked ?? 0, scale: t.size, ty: t.ty, paint: t.paint, crew: crew(t, a, v > 1) }); continue; }
    t.parked = Math.atan2(e.x - b.x, -(e.z - b.z));
    const turn = v > 30 ? wrap(Math.atan2(e.x - a.x, a.z - e.z) - Math.atan2(a.x - b.x, b.z - a.z)) / 2 : 0;
    const c = crew(t, a, true, Math.atan(v * turn / 9.8), 0, 0, turn); out.push({ ...a, t, heading: t.parked, pitch: c.on ? c.nose : Math.atan2(e.y - b.y, v * 4) + c.nose, scale: t.size, ty: t.ty, paint: t.paint, crew: c });
  }
  const far = (o) => Math.hypot(o.x - lastAt.x, o.z - lastAt.z);
  return out.sort((a, b) => far(a) - far(b)).slice(0, range > 20000 ? 90 : 40);
}
let lastAt = { x: 0, z: 0 };

// The forecast in force now, checked against the path flown: near is where the aircraft was at the predicted time, miss
// the distance over the ground in nm.
function refresh() {
  const t = plane.t; let cut = null;
  for (const c of plane.forecasts.keys()) if (c <= T && T < c + 60) cut = c;
  const key = `${cut ?? 'x' + Math.floor(T / 60)}${compare}`;
  if (shown?.key === key && shown.plane === plane) return;
  const from = Math.max(t.begin, (cut ?? Math.floor(T / 60) * 60) - 30), to = Math.min(t.end, (cut ?? T) + LEAD[4]), actual = [];
  for (let s = from; s < to; s++) actual.push(where(t, s));
  actual.push(where(t, to)); if (actual.length < 2) actual.unshift(where(t, to - 1));
  const predictions = [], add = (list, color) => list.forEach((q, k) => {
    const x = q.x, z = q.z, ground = Math.max(0, groundAt(G, x, z)), heard = cut + LEAD[k] <= t.end + 1;
    const near = heard ? where(t, cut + LEAD[k]) : null, miss = near ? Math.hypot(x - near.x, z - near.z) : Infinity;
    predictions.push({ label: `${MIN[k]} min`, t: cut + LEAD[k], x, y: Math.max(q.alt, ground + 15), z, ground, near, miss: miss / NM, color });
  });
  if (cut !== null) { const f = plane.forecasts.get(cut); add(f.new); if (compare) add(f.old, VIOLET); }
  shown = { key, plane, cut, actual, predictions };
  scene.setFlight({ actual, predictions, scale: t.size, ty: t.ty, paint: t.paint });
  $('tags').replaceChildren();
  predictions.slice(0, 5).forEach((p, k) => {              // one label a time, with step 2,000's distance beside it when comparing
    p.tag = tag('p', p.label, !p.near ? 'not tracked that long' : compare ? `${p.miss.toFixed(1)} nm off, step 2,000: ${predictions[k + 5].miss.toFixed(1)}` : `${p.miss.toFixed(1)} nm off`);
    if (p.near) { p.mark = document.createElement('div'); p.mark.className = 'm'; p.mark.textContent = MIN[k]; $('tags').append(p.mark); }      // the minute, on the white line
  });
  tip = tag('', '', ''); tip.hidden = true;
  $('made').textContent = cut === null ? '' : ` at 1, 2, 5, 10 and 15 minutes, predicted at ${time12(cut)}`;
  stats();
}
let tip = null;
const tag = (c, text, more) => { const d = document.createElement('div'), s = document.createElement('small'); d.className = `t ${c}`; d.textContent = text; s.textContent = more; d.append(s); $('tags').append(d); return d; };
const time12 = (s) => new Intl.DateTimeFormat('en-US', { timeZone: D.timezone, hour: 'numeric', minute: '2-digit' }).format(new Date((hour.start + s) * 1000)).replace(' AM', ' am').replace(' PM', ' pm').replace(/\u202f/g, ' ');

/* ---------- choosing ---------- */
let loading = 0;
async function airport(region, wanted) {
  const mine = ++loading;
  $('airport').value = region; say(`Loading ${PLACES[region]}`);
  try {
    const [d, g] = await Promise.all([loadFlights(region), loadGround(region)]);
    if (mine !== loading) return;
    D = d; G = g;
    const seen = TRAINED.includes(region);
    $('held').hidden = false; $('held').classList.toggle('seen', seen);
    $('held').firstChild.textContent = seen ? 'Held-out days' : 'Held-out airport';
    $('held').lastChild.textContent = seen ? 'Airspace-JEPA trained here, but never on these days.' : `Airspace-JEPA never trained on ${PLACES[region]} traffic.`;
    scene.setPlace(g); g.photos.forEach((p) => p.close()); g.photos = null;
    scene.setBuildings(g.buildings); g.buildings = null; scene.setLamps(g.lamps); g.lamps = null; scene.setStructures(g.structures); scene.setShapes(g.shapes); g.shapes = null;
    g.close.forEach(async (c, i) => {                        // the sharper photographs arrive while the flight is already on
      scene.setClose(i, { box: c.box, glow: c.glow });
      try { const im = await image(c.path, 2048); if (mine === loading) scene.setClose(i, { photo: im }); im.close(); } catch (e) { console.warn(e); }
    });
    const list = $('flight'); list.replaceChildren();
    d.hours.forEach((h, n) => GROUPS.forEach((name) => {
      const some = h.planes.filter((p) => p.group === name); if (!some.length) return;
      const o = document.createElement('optgroup'); o.label = `${name}, ${h.label}`;
      for (const p of some) o.append(new Option(p.t.ty ? `${p.name} (${p.t.ty})` : p.name, `${n}:${p.i}`));
      list.append(o);
    }));
    const all = d.hours.flatMap((h, n) => h.planes.map((p) => [n, p]));
    const [star, start] = STARS[region] || [], first = all.find(([, p]) => p.name === (wanted || star)) || all.find(([, p]) => p.group === 'Arriving' && p.forecasts.size >= 15 && p.t.size >= 1 && p.t.ty) || all[0];
    choose(first[0], first[1], first[1].name === star ? start : undefined); say('');
  } catch (e) { if (mine === loading) say('The airport did not load. Check the connection, then reload the page.'); console.error(e); }
}
function choose(n, p, at) {
  hour = D.hours[n]; plane = p;
  const up = steps(p.t).lifts.find((l) => l.t < p.from && l.t > p.from - 300);      // a departure starts on the runway, before its first forecast
  if (up) p.from = Math.max(p.t.begin, up.t - 25);
  T = clamp(at ?? p.from, p.from, p.end); shown = null; camH = null; picked = null; span = 0;
  lastAt = where(p.t, T);
  $('flight').value = `${n}:${p.i}`; $('scrub').min = p.from; $('scrub').max = p.end; $('name').textContent = `${p.name}, ${PLACES[D.region]}`;
  light();
}
/* The light. "Actual" has the sun where it really was at the recorded minute, and colors to match its height. Golden hour,
   dusk and day are looks: the sun stands where it was that day at that hour. Night is lit by a moon that is only a look. */
const SKIES = [[-10, 'night'], [-1, 'dusk'], [.7, 'dusk'], [5, 'golden'], [15, 'day']];       // the sun's height in degrees, and the colors then
function sky(el) {
  let i = 1; while (i < SKIES.length - 1 && el > SKIES[i][0]) i++;
  const [a, from] = SKIES[i - 1], [b, to] = SKIES[i], f = clamp((el - a) / (b - a), 0, 1), A = { ground: 1, ...LOOKS[from] }, B = { ground: 1, ...LOOKS[to] }, mix = (x, y) => x + (y - x) * f, out = {};
  for (const k in A) out[k] = Array.isArray(A[k]) ? A[k].map((x, n) => mix(x, B[k][n])) : mix(A[k], B[k]);
  return { ...out, cover: .52 };                            // the same clouds all through the flight
}
function light() {
  const now = hour.start + T, [lat, lon] = G.ref;
  if (look === 'night') scene.setLook({ ...LOOKS.night, key: look });
  else {
    const s = sunAt(look === 'actual' ? now : look === 'day' ? noon(now, lat, lon) : falls(now, lat, lon, LOOKS[look].sunEl), lat, lon);
    scene.setLook({ ...(look === 'actual' ? sky(s.el * 180 / Math.PI) : LOOKS[look]), sunAz: s.az, sunEl: s.el, key: look });
  }
  for (const x of $('looks').children) x.setAttribute('aria-pressed', x.dataset.l === look);
}
function next() {                                           // the flight is over: go on to the next one of its kind
  const n = D.hours.indexOf(hour), same = hour.planes.filter((q) => q.group === plane.group), p = same[(same.indexOf(plane) + 1) % same.length];
  choose(n, p);
}
for (const [label, keys] of [['Held out: never trained on', Object.keys(PLACES).filter((k) => !TRAINED.includes(k))], ['Trained here, on other days', TRAINED]]) {
  const o = document.createElement('optgroup'); o.label = label;
  for (const k of keys) o.append(new Option(PLACES[k], k));
  $('airport').append(o);
}
$('airport').onchange = (e) => { e.target.blur(); film('follow'); airport(e.target.value); };
$('flight').onchange = (e) => { e.target.blur(); const [n, i] = e.target.value.split(':').map(Number); choose(n, D.hours[n].planes.find((p) => p.i === i)); };
$('looks').innerHTML = Object.entries(NAMES).map(([k, v]) => `<button data-l="${k}">${v}</button>`).join('');
$('looks').onclick = (e) => { if (e.target.dataset.l) { look = e.target.dataset.l; if (plane) light(); } };
const icon = () => { $('play').innerHTML = `<svg width="18" height="18" fill="currentColor" aria-hidden="true"><path d="${playing ? 'M3 2h4v14H3zM11 2h4v14h-4z' : 'M4 1l12 8-12 8z'}"/></svg>`; $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); };
const toggle = () => { playing = !playing; icon(); };
const pace = () => { $('speed').textContent = `${speed}x`; };
const old = () => { $('old').setAttribute('aria-pressed', compare); $('oldkey').hidden = !compare; };
icon(); pace(); old();
$('play').onclick = toggle;
$('scrub').oninput = (e) => { T = +e.target.value; camH = null; };
$('speed').onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; pace(); };
$('old').onclick = () => { compare = !compare; old(); };
$('reset').onclick = () => { yaw = HOME; lift = 0; zoom = 1; };
$('map').onclick = () => { wide = !wide; };
addEventListener('keydown', (e) => { if (e.code === 'Space' && !/BUTTON|SELECT/.test(e.target.tagName)) { e.preventDefault(); toggle(); } });

/* ---------- the error panel ---------- */
let scope = 'now';
const median = (a) => { const s = Float64Array.from(a).sort(), n = s.length; return (s[(n - 1) >> 1] + s[n >> 1]) / 2; }, mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
function stats() {                                          // worked out again each time the model predicts, from what it has said by then
  const made = hour.cutoffs.filter((c) => c <= T), latest = made[made.length - 1], from = scope === 'one' ? plane.errors : hour.errors;
  const said = (scope === 'now' ? made.slice(-1) : made).flatMap((c) => from.get(c) || []);
  const sets = compare ? [0, 1] : [0], rows = MIN.map((_, k) => { const e = said.map((q) => q[k]).filter(Boolean); return sets.map((m) => { const a = e.map((q) => q[m]); return a.length ? [median(a), mean(a)] : null; }); });
  const most = Math.max(...rows.flat().map((r) => r ? r[0] : 0)) || 1, n = said.length.toLocaleString('en-US');
  const cell = (r, j, m) => `<td class="${m ? 'o' : 'c'}">${r ? r[j].toFixed(1) : '–'}</td>`, span = compare ? ' colspan="2"' : '';
  $('stats').querySelector('table').innerHTML = `<thead><tr><th scope="col"${compare ? ' rowspan="2"' : ''}>Ahead</th><td${compare ? ' rowspan="2"' : ''}></td><th scope="col"${span}>Median</th><th scope="col"${span}>Average</th></tr>${
    compare ? `<tr class="who">${'<th scope="col"><i class="c"></i>16,000</th><th scope="col"><i class="o"></i>2,000</th>'.repeat(2)}</tr>` : ''}</thead><tbody>${
    rows.map((r, k) => `<tr><th scope="row">${MIN[k]} min</th><td class="bars" aria-hidden="true">${r.map((v, m) => `<i class="${m ? 'o' : 'c'}" style="width:${v ? Math.max(3, v[0] / most * 100) : 0}%"></i>`).join('')}</td>${
      [0, 1].map((j) => r.map((v, m) => cell(v, j, m)).join('')).join('')}</tr>`).join('')}</tbody>`;
  $('stats').querySelector('p').textContent = latest === undefined ? 'No predictions yet.' : `${
    scope === 'now' ? `The ${n} aircraft predicted at ${time12(latest)}` : scope === 'one' ? `${plane.name}: ${n} ${said.length === 1 ? 'forecast' : 'forecasts'} up to ${time12(latest)}` : `${n} forecasts, all aircraft, ${time12(made[0])} to ${time12(latest)}`}. Bars show the median.`;
  $('stats').hidden = false;
}
$('scope').onclick = (e) => { if (!e.target.dataset.s) return; scope = e.target.dataset.s; for (const b of $('scope').children) b.setAttribute('aria-pressed', b === e.target); stats(); };
const fold = (open) => { $('stats-open').setAttribute('aria-expanded', open); $('stats-body').hidden = !open; };
$('stats-open').onclick = () => fold($('stats-body').hidden);
fold(innerWidth > 700 && innerHeight > 680);                // small screens start with it closed
new ResizeObserver(() => document.body.style.setProperty('--bar', `${$('bar').offsetHeight}px`)).observe($('bar'));

/* ---------- the camera ---------- */
/* The camera. Follow: pinned to the aircraft. Watch: stays where it is and turns to keep the aircraft in view. Fly: goes
   anywhere, and stays there. cam is where it is and where it looks: heading, and tilt above the horizon. */
const CAMERAS = { follow: 'Follow', watch: 'Watch', fly: 'Fly' }, touch = matchMedia('(pointer: coarse)').matches;
const HOW = { watch: 'The camera stays here and turns with the aircraft. ', fly: 'The camera stays where you leave it. Drag to look around. ' };
const MOVES = touch ? 'Pinch to go forward or back, slide two fingers to move.' : 'W A S D or arrows to move, E and Q for up and down, Shift to go faster, scroll to go forward.';
const cam = { x: 0, y: 0, z: 0, h: 0, tilt: 0, clear: 100 }, held = new Set(), glide = [0, 0, 0]; let mode = 'follow';
const KEYS = { KeyW: [0, 0, 1], ArrowUp: [0, 0, 1], KeyS: [0, 0, -1], ArrowDown: [0, 0, -1], KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0], KeyD: [1, 0, 0], ArrowRight: [1, 0, 0], KeyE: [0, 1, 0], KeyQ: [0, -1, 0] };
function film(m) {
  mode = m; glide.fill(0); for (const b of $('cameras').children) b.setAttribute('aria-pressed', b.dataset.m === m);
  $('how').hidden = m === 'follow'; $('how').textContent = m === 'follow' ? '' : HOW[m] + MOVES;
}
$('cameras').innerHTML = Object.entries(CAMERAS).map(([k, v]) => `<button data-m="${k}">${v}</button>`).join('');
$('cameras').onclick = (e) => { if (e.target.dataset.m) film(e.target.dataset.m); }; film('follow');
addEventListener('keydown', (e) => {
  if (e.key === 'Shift') held.add('Shift');
  if (!KEYS[e.code] || !plane || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'SELECT' || (e.target.tagName === 'INPUT' && e.code.startsWith('Arrow'))) return;
  e.preventDefault(); held.add(e.code); if (mode === 'follow') film('fly');
});
addEventListener('keyup', (e) => held.delete(e.key === 'Shift' ? 'Shift' : e.code));
addEventListener('blur', () => held.clear());
// Moves the camera in metres: to its right, straight up, and the way it looks. It stays above the ground and near the map.
function go(right, up, on) {
  const c = Math.cos(cam.tilt), s = Math.sin(cam.h), k = Math.cos(cam.h);
  cam.x = clamp(cam.x + s * c * on + k * right, -200000, 200000); cam.z = clamp(cam.z - k * c * on + s * right, -200000, 200000);
  const floor = Math.max(0, groundAt(G, cam.x, cam.z)); cam.y = clamp(cam.y + Math.sin(cam.tilt) * on + up, floor + 2.5, FARTHEST); cam.clear = cam.y - floor;
}
const stride = () => clamp(cam.clear * .8, 40, 30000);      // metres a second: slow near the ground, fast from high up
function roam(dt, p) {
  const want = [0, 0, 0]; for (const k of held) if (KEYS[k]) KEYS[k].forEach((v, i) => { want[i] += v; });
  const v = stride() * (held.has('Shift') ? 4 : 1), ease = 1 - Math.exp(-dt * 7); want.forEach((w, i) => { glide[i] += (clamp(w, -1, 1) * v - glide[i]) * ease; if (!w && Math.abs(glide[i]) < .05) glide[i] = 0; });
  go(...glide.map((g) => g * dt));
  if (mode === 'watch') { const dx = p.x - cam.x, dy = p.y - cam.y, dz = p.z - cam.z; cam.h = Math.atan2(dx, -dz); cam.tilt = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.5, 1.5); }
}
// The followed aircraft's details, on it, or at the edge of the screen with an arrow toward it. A tap turns the camera to it.
function pin(p) {
  const el = $('pin'); el.hidden = mode === 'follow'; if (el.hidden) return;
  const dx = p.x - cam.x, dy = p.y - cam.y, dz = p.z - cam.z, sh = Math.sin(cam.h), ch = Math.cos(cam.h), st = Math.sin(cam.tilt), ct = Math.cos(cam.tilt);
  const flat = sh * dx - ch * dz, right = ch * dx + sh * dz, on = flat * ct + dy * st, up = dy * ct - flat * st;
  const w = canvas.clientWidth, h = canvas.clientHeight, half = el.offsetWidth / 2 + 14, s = scene.project(p.x, p.y, p.z);
  const top = Math.min(h * .4, Math.max($('map').getBoundingClientRect().bottom, document.querySelector('header').getBoundingClientRect().bottom) + 34), foot = Math.max(top + 40, $('bar').getBoundingClientRect().top + 10);
  let x = s.x, y = s.y - 40, arrow = '';
  if (!(on > 0 && s.visible && s.y < foot)) {
    const cx = w / 2, cy = (top + foot) / 2, n = Math.hypot(right, up) || 1, a = right / n, b = -up / n, k = Math.min((cx - half) / Math.max(1e-3, Math.abs(a)), (foot - top) / 2 / Math.max(1e-3, Math.abs(b)));
    x = cx + a * k; y = cy + b * k; arrow = `${Math.atan2(a, -b)}rad`;
  }
  $('pin-arrow').hidden = !arrow; $('pin-arrow').style.transform = `rotate(${arrow || '0rad'})`;
  $('pin-name').textContent = plane.name; $('pin-more').textContent = `${feet(p.y)} ft, ${Math.round(p.speed * 1.944 / 5) * 5} kt, ${(Math.hypot(dx, dy, dz) / NM).toFixed(1)} nm away`;
  el.style.transform = `translate(${clamp(x, half, w - half).toFixed(1)}px,${Math.max(30, y).toFixed(1)}px) translate(-50%,-50%)`;
}
$('pin').onclick = () => { if (!plane) return; const p = sampleTrack(shown.actual, T), dx = p.x - cam.x, dz = p.z - cam.z; cam.h = Math.atan2(dx, -dz); cam.tilt = clamp(Math.atan2(p.y - cam.y, Math.hypot(dx, dz)), -1.5, 1.5); };
const ptr = new Map(); let moved = 0, pinch = 0, middle = null;
canvas.onpointerdown = (e) => { if (!ptr.size) moved = 0; ptr.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); };
canvas.onpointermove = (e) => {
  const o = ptr.get(e.pointerId); if (!o) return;
  const dx = e.clientX - o[0], dy = e.clientY - o[1]; o[0] = e.clientX; o[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
  if (mode !== 'follow') {
    if (ptr.size === 2) {
      const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = stride() * .004;
      if (pinch) go((middle[0] - m[0]) * k, (m[1] - middle[1]) * k, (d - pinch) * k * 1.5); pinch = d; middle = m;
    } else if (ptr.size === 1) { if (mode === 'watch' && moved >= 8) film('fly'); if (mode === 'fly') { cam.h = wrap(cam.h - dx * .003); cam.tilt = clamp(cam.tilt + dy * .003, -1.5, 1.5); } }
    return;
  }
  if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom = zoomed(zoom * pinch / d); pinch = d; }
  else { yaw = wrap(yaw - dx * .006); lift = clamp(lift + dy * .005, -1.8, 1.17); }
};
canvas.onpointerup = canvas.onpointercancel = (e) => {
  ptr.delete(e.pointerId); pinch = 0; if (moved >= 8) return;
  let best = 34; picked = null;                             // a tap on another aircraft names it
  for (const o of traffic) { const s = scene.project(o.x, o.y, o.z), d = Math.hypot(s.x - e.offsetX, s.y - e.offsetY); if (s.visible && d < best) { best = d; picked = o.t; } }
};
canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (mode !== 'follow') { if (plane) go(0, 0, -clamp(e.deltaY, -200, 200) * stride() * .002); return; } zoom = zoomed(zoom * Math.exp(e.deltaY * .0014)); }, { passive: false });

/* ---------- labels and the round map ---------- */
const hit = (q, x, y, w, h) => x < q[0] + q[2] + 6 && x + w + 6 > q[0] && y < q[1] + q[3] + 4 && y + h + 4 > q[1];
function labels() {
  const cw = canvas.clientWidth, put = [], top = $('map').getBoundingClientRect(), foot = $('bar').getBoundingClientRect().top + 30;
  put.push([top.left, top.top, top.width, top.height]); const head = document.querySelector('header').getBoundingClientRect(); put.push([head.left, head.top, head.width, head.height]);
  const box = $('stats').getBoundingClientRect(); put.push([box.left, box.top, box.width, box.height]);
  if (mode !== 'follow') { const b = $('pin').getBoundingClientRect(); put.push([b.left, b.top, b.width, b.height]); }
  for (const { s, d } of shown.predictions.filter((p) => p.tag).map((p) => ({ s: scene.project(p.x, p.y, p.z), d: p.tag })).sort((a, b) => a.s.depth - b.s.depth)) {
    d.hidden = !s.visible; if (!s.visible) continue;
    const w = d.offsetWidth, h = d.offsetHeight; let x = s.x + 22, y = s.y - h / 2; if (x + w > cw - 10) x = s.x - 22 - w;
    for (let k = 0; k < 6; k++) for (const q of put) if (hit(q, x, y, w, h)) y = q[1] - h - 6 > 8 ? q[1] - h - 6 : q[1] + q[3] + 6;
    if (y + h > foot || y < 0 || put.some((q) => hit(q, x, y, w, h))) { d.hidden = true; continue; }
    put.push([x, y, w, h]); d.style.transform = `translate(${x}px,${y}px)`;
  }
  const marks = [];
  for (const p of shown.predictions) {
    if (!p.mark) continue;
    const s = scene.project(p.near.x, p.near.y, p.near.z), x = s.x - 10, y = s.y + 10;
    p.mark.hidden = !s.visible || y + 20 > foot || marks.some((q) => hit(q, x, y, 20, 18)) || put.some((q) => hit(q, x, y, 20, 18)); if (p.mark.hidden) continue;
    marks.push([x, y, 20, 18]); p.mark.style.transform = `translate(${x}px,${y}px)`;
  }
  const o = traffic.find((q) => q.t === picked), s = o && scene.project(o.x, o.y, o.z);
  tip.hidden = !s?.visible;
  if (!tip.hidden) { tip.firstChild.textContent = o.t.f || o.t.id.toUpperCase(); tip.lastChild.textContent = `${feet(o.y)} ft`; tip.style.transform = `translate(${Math.min(s.x + 14, cw - tip.offsetWidth - 10)}px,${s.y - 50}px)`; }
}
const feet = (m) => (Math.round(m / FT / 100) * 100).toLocaleString('en-US');
function map(p, dt) {                                       // the way flown is up; the whole forecast fits unless tapped
  const c = $('map').firstChild, d = Math.min(2, devicePixelRatio || 1), s = Math.round(c.clientWidth * d); if (!s) return; if (c.width !== s) c.width = c.height = s;
  let reach = 7000;
  if (wide) for (const q of [...shown.predictions, shown.actual[shown.actual.length - 1]]) {
    const x = q.x - p.x, z = q.z - p.z, up = x * Math.sin(p.heading) - z * Math.cos(p.heading), side = x * Math.cos(p.heading) + z * Math.sin(p.heading);
    // smallest circle (centre 0.32 of its radius ahead of the aircraft) that holds the point, with a margin
    const k = 1 - .32 * .32, r2 = up * up + side * side; reach = Math.max(reach, 1.12 * (-.32 * up + Math.sqrt(.1024 * up * up + k * r2)) / k);
  }
  reach = Math.min(reach, 95000); span = span ? span + (reach - span) * Math.min(1, dt * 3 + (still ? 1 : 0)) : reach;
  const g = c.getContext('2d'), k = s / 2 / span, u = d / k;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#263a62'; g.fillRect(0, 0, s, s); g.translate(s / 2, s * .66); g.rotate(-p.heading); g.scale(k, k); g.translate(-p.x, -p.z);
  for (const m of G.map) g.drawImage(m.canvas, ...m.box, m.box[2]);
  g.lineWidth = 2.5 * u; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.beginPath(); shown.actual.forEach((q, i) => { if (q.t < T || i % 4 && i < shown.actual.length - 1) return; g.lineTo(q.x, q.z); }); g.stroke();
  g.fillStyle = '#dff3ff'; for (const o of traffic) { g.beginPath(); g.arc(o.x, o.z, 1.8 * u, 0, 7); g.fill(); }
  for (const o of [...shown.predictions].reverse()) {
    g.strokeStyle = g.fillStyle = o.color ? '#b39dff' : '#ff3db0'; g.lineWidth = 2 * u;
    if (o.near) { g.beginPath(); g.moveTo(o.near.x, o.near.z); g.lineTo(o.x, o.z); g.stroke(); g.save(); g.fillStyle = '#fff'; g.beginPath(); g.arc(o.near.x, o.near.z, 2.6 * u, 0, 7); g.fill(); g.restore(); }
    g.beginPath(); g.arc(o.x, o.z, (o.color ? 3.4 : 4.4) * u, 0, 7); g.fill(); g.strokeStyle = '#1b1428'; g.lineWidth = 1.5 * u; g.stroke();
  }
  g.translate(p.x, p.z); g.rotate(p.heading); g.scale(u, u); g.fillStyle = '#fff'; g.strokeStyle = '#1b1428'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, -9); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke();
}

/* ---------- each frame ---------- */
const base = () => Math.max(26, (canvas.clientHeight > canvas.clientWidth ? 118 : 92) * (plane?.t.size || 1));      // the camera's distance at zoom 1
function draw(dt) {
  refresh(); if (look === 'actual' && Math.abs(T - lit) > 5) { lit = T; light(); }
  const p = sampleTrack(shown.actual, T), k = plane.t.size; if (mode !== 'follow') roam(dt, p); lastAt = mode === 'follow' ? p : cam; traffic = others();
  if (camH === null) camH = p.heading; camH += wrap(p.heading - camH) * Math.min(1, dt * 2.2 * Math.max(1, speed / 4));
  const tall = canvas.clientHeight > canvas.clientWidth, a = camH + yaw, full = base() * zoom,
    room = Math.max(0, p.y - Math.max(0, groundAt(G, p.x, p.z)) - 2.5), el = Math.max(.33 + lift, -Math.asin(Math.min(1, room / base() * 2))),
    R = el < 0 ? Math.min(full, Math.max(base() * .5, room / Math.sin(-el))) : full,      // from below, no farther than the ground
    f = [Math.sin(a), -Math.cos(a)], ahead = Math.max(0, Math.cos(yaw)) * 1.3 * Math.min(R, base()) * Math.max(0, 1 - Math.abs(lift));
  let eye = [p.x - f[0] * R * Math.cos(el), p.y + R * Math.sin(el), p.z - f[1] * R * Math.cos(el)], target = [p.x + f[0] * ahead, p.y + 5 * k * R / base(), p.z + f[1] * ahead];
  let floor = Math.max(0, groundAt(G, eye[0], eye[2])); eye[1] = Math.max(eye[1], floor + clamp(2.5 + el * 25, 2.5, 10)); range = R;
  if (mode === 'follow') {                                  // flying off starts from here
    const v = target.map((q, i) => q - eye[i]); Object.assign(cam, { x: eye[0], y: eye[1], z: eye[2], clear: eye[1] - floor, h: Math.atan2(v[0], -v[2]), tilt: clamp(Math.atan2(v[1], Math.hypot(v[0], v[2])), -1.5, 1.5) });
  } else {
    const c = Math.cos(cam.tilt); eye = [cam.x, cam.y, cam.z]; floor = cam.y - cam.clear; range = cam.clear * 3;
    target = [cam.x + Math.sin(cam.h) * c * 100, cam.y + Math.sin(cam.tilt) * 100, cam.z - Math.cos(cam.h) * c * 100];
  }
  const close = Math.min(...[p, ...traffic].map((o) => Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2])));
  const q = sampleTrack(shown.actual, T + 1.5), r = sampleTrack(shown.actual, T - .5), fly = p.speed > 30 ? .5 : 0;
  const own = crew(plane.t, p, p.speed > 1, fly ? p.roll : 0, (q.roll - r.roll) * fly, (q.pitch - r.pitch) * fly, p.speed > 5 ? wrap(q.heading - r.heading) / 2 : 0);
  scene.render({ time: T, crew: own, clock, fov: tall ? 1.15 : .92, eye, range, close, clear: eye[1] - floor, target, traffic,
    boats: G.boats.filter((b) => Math.hypot(b.x - lastAt.x, b.z - lastAt.z) < 14000).map((b) => { const q = b.a + clock * b.v / b.r; return { x: b.x + Math.cos(q) * b.r, z: b.z + Math.sin(q) * b.r, heading: q + Math.PI, size: b.size }; }),
    lights: scene.look.lights > .2 ? cars(eye) : [], cables: G.cables.filter((c) => Math.hypot(c.a[0] - eye[0], c.a[2] - eye[2]) < 12000) });
  pin(p); labels(); map(p, dt);
  $('reset').hidden = mode !== 'follow' || yaw === HOME && !lift && zoom === 1; $('scrub').value = T; $('time').textContent = time12(T);
  $('now').textContent = `${feet(p.y)} ft, ${Math.round(p.speed * 1.944 / 5) * 5} kt`;
}
let last = 0, slow = 0, count = 0, lit = 0;
function frame(ms) {
  if (stopped) return;
  requestAnimationFrame(frame);
  const raw = (ms - last) / 1000, dt = Math.min(.1, raw); last = ms;
  if (!plane) return;
  if (raw < .5 && ++count && (slow += raw) && count === 40) {      // keep the motion smooth on slower machines
    const f = slow / 40; slow = count = 0;
    if (f > .03) scene.scale *= .85; else if (f < .0175 && scene.scale < 1) scene.scale *= 1.05;
  }
  if (!still) clock += dt;
  if (playing) { T += dt * speed; if (T >= plane.end) next(); }
  draw(dt);
}
window.view = { get state() { return { T, plane: plane?.name, region: D?.region, shown, traffic: traffic.length, drawn: scene.drawn, scale: scene.scale, error: scene.gl.getError() }; },
  set(o) { playing = false; icon(); if (o.scale) scene.scale = o.scale; if (o.t !== undefined) T = clamp(o.t < 1 ? plane.from + o.t * (plane.end - plane.from) : o.t, plane.from, plane.end); if (o.look) { look = o.look; light(); } yaw = o.yaw ?? yaw; lift = o.lift ?? lift; zoom = o.zoom ?? zoom; if (o.mode) film(o.mode); if (o.cam) { Object.assign(cam, o.cam); go(0, 0, 0); } camH = null; span = 0; draw(0); } };
airport(PLACES[query.get('airport')] ? query.get('airport') : 'sea', query.get('flight'));
requestAnimationFrame(frame);
