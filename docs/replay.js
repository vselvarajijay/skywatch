/* Airspace replay: a busy hour of traffic with Skywatch-1's forecasts. The model gives positions at 1, 2, 5, 10 and 15
   minutes, not a path, so the map draws spots and never joins them. Each minute brings a new forecast from the
   aircraft's real position. When a forecast comes due it is marked right (teal dot) or wrong (amber cross), with a
   dotted line to where the aircraft really was, against a tolerance in nautical miles.
   Data: assets/replay/<region>.json, written by scripts/build_replay.py. Positions are in 10 m units east and
   north of the airport, altitudes in 100 ft. */
(() => {
const root = document.getElementById('replay-app');
if (!root) return;
const $ = (s) => root.querySelector(s);
const canvas = $('canvas'), ctx = canvas.getContext('2d');
const tip = $('.rp-tip');
const ZONES = {sea: 'America/Los_Angeles', bos: 'America/New_York', hnl: 'Pacific/Honolulu'};
const LEAD = [1, 2, 5, 10, 15].map((m) => m * 60 - 10);     // seconds after the cutoff of each horizon
const TRAIL_S = 180;                                          // trail length, seconds
const cache = {};
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

let D = null, hour = null, T = 0, playing = !reduce, speed = 30, last = 0, visible = true;
let showOthers = false, auto = true, snap = true;              // following: hide the rest, and fit the view by itself
let half = 40, cx = 0, cy = 0, sel = -1, hover = -1, showActual = true, showStraight = false, showOld = false, hz = 4, tolNm = 3;
const MIN = [1, 2, 5, 10, 15];
const tolKm = () => tolNm * 1.852;
let W = 0, Hh = 0, dpr = 1, colors = {};

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  colors = {bg: v('--bg'), ink: v('--ink'), soft: v('--soft'), line: v('--line'), hot: v('--hot'), hotink: v('--hotink'), good: v('--good'), miss: v('--miss'), old: v('--old')};
}

/* ---------- data ---------- */
async function load(region) {
  if (!cache[region]) {
    const [d, old] = await Promise.all([region, `${region}-step-2000`].map(async (f) => (await fetch(`assets/replay/${f}.json`)).json()));
    cache[region] = prepare(d, old);
  }
  return cache[region];
}

// old: the first weights' positions (step 2,000) for the same forecasts, in the same order
function prepare(d, old) {
  d.hours.forEach((h, n) => {
    const step = d.track_step_s;
    for (const t of h.tracks) {            // dense arrays on the 20 s grid, NaN where not heard
      const k0 = t.t[0], n = t.t[t.t.length - 1] - k0 + 1;
      const xy = new Float32Array(n * 3).fill(NaN), g = new Uint8Array(n);
      t.t.forEach((k, j) => { const o = (k - k0) * 3; xy[o] = t.x[j] / 100; xy[o + 1] = t.y[j] / 100; xy[o + 2] = t.a[j] * 100; g[k - k0] = t.g[j]; });
      t.k0 = k0; t.n = n; t.xy = xy; t.gnd = g; t.step = step;
    }
    // every forecast's error against where the aircraft really was, for the running score
    h.scores = [];
    h.forecasts.forEach((row, j) => {
      const c = h.cutoffs[j];
      row.forEach((f, m) => {
        f.p = toPts(f.p); f.s = toPts(f.s); f.o = toPts(old.hours[n][j][m]);
        const tr = h.tracks[f.i];
        f.start = at(tr, c - 10);
        f.act = LEAD.map((L) => at(tr, c + L));
        f.err = LEAD.map((L, k) => { const q = f.act[k]; return q ? [Math.hypot(f.p[k][0] - q[0], f.p[k][1] - q[1]), Math.hypot(f.s[k][0] - q[0], f.s[k][1] - q[1]), Math.hypot(f.o[k][0] - q[0], f.o[k][1] - q[1])] : null; });
        f.err.forEach((e, k) => { if (e) h.scores.push({t: c + LEAD[k], k, m: e[0], s: e[1], o: e[2]}); });
      });
    });
    h.of = h.forecasts.map((row) => new Map(row.map((f) => [f.i, f])));
    h.planes = planes(d, h);
    h.scores.sort((a, b) => a.t - b.t);
    h.end = h.cutoffs[0] + 3600;
  });
  return d;
}
// the aircraft worth following: forecast for ten minutes or more, sorted by when they appear
function planes(d, h) {
  const seen = new Map();
  h.forecasts.forEach((row, j) => row.forEach((f) => { const p = seen.get(f.i); if (p) { p.to = h.cutoffs[j]; p.n++; } else seen.set(f.i, {i: f.i, from: h.cutoffs[j], to: h.cutoffs[j], n: 1}); }));
  const fields = d.airports || [{x: 0, y: 0}];
  const landed = (tr, k) => tr.g[k] || (tr.a[k] < 20 && fields.some((p) => Math.hypot(tr.x[k] - p.x, tr.y[k] - p.y) < 1000));   // on the ground, or below 2,000 ft within 10 km
  return [...seen.values()].filter((p) => p.n >= 10).map((p) => {
    const tr = h.tracks[p.i], up = landed(tr, 0), down = landed(tr, tr.t.length - 1);
    const airline = /^[A-Z]{3}\d/.test(tr.f || '');
    return {...p, group: !airline ? 'Small and private aircraft' : down && !up ? 'Airline flights, arriving' : up && !down ? 'Airline flights, departing' : 'Airline flights, other'};
  }).sort((a, b) => a.from - b.from);
}
const GROUPS = ['Airline flights, arriving', 'Airline flights, departing', 'Airline flights, other', 'Small and private aircraft'];
const nameOf = (tr) => tr.f || tr.id.toUpperCase();
const hidden = (i) => sel >= 0 && !showOthers && i !== sel;    // following one aircraft masks the rest

const toPts = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i] / 100, a[i + 1] / 100]); return o; };

function at(tr, s) {                                  // [x km, y km, alt ft, on ground] at s seconds, or null
  const u = s / tr.step - tr.k0, i = Math.floor(u);
  if (i < 0 || i >= tr.n) return null;
  const a = tr.xy, o = i * 3;
  if (Number.isNaN(a[o])) return null;
  if (i + 1 >= tr.n || Number.isNaN(a[o + 3])) return u - i < 0.01 ? [a[o], a[o + 1], a[o + 2], tr.gnd[i]] : null;
  const w = u - i;
  return [a[o] + (a[o + 3] - a[o]) * w, a[o + 1] + (a[o + 4] - a[o + 1]) * w, a[o + 2] + (a[o + 5] - a[o + 2]) * w, tr.gnd[i]];
}

function cutoffIndex() {
  let j = -1;
  for (let k = 0; k < hour.cutoffs.length; k++) if (hour.cutoffs[k] <= T) j = k;
  return j;
}
// the newest forecast already due at horizon k, if it came due in the last minute: its index in the cutoffs, or -1
function dueIndex(k) {
  let j = -1;
  for (let n = 0; n < hour.cutoffs.length; n++) if (hour.cutoffs[n] + LEAD[k] <= T) j = n;
  return j >= 0 && T - hour.cutoffs[j] - LEAD[k] < 60 ? j : -1;
}

// Earlier forecasts of the present moment that can be checked: for the aircraft being followed, the one made 1, 2, 5, 10
// and 15 minutes ago (up to the chosen time); for the rest, only the one made the chosen time ago. The oldest come first.
function checks() {
  const out = [];
  for (let k = hz; k >= 0; k--) {
    const j = dueIndex(k);
    if (j >= 0) for (const f of hour.forecasts[j]) if (f.act[k] && !hidden(f.i) && (k === hz || f.i === sel)) out.push([f, k]);
  }
  return out;
}

/* ---------- drawing ---------- */
// the view: centre (cx, cy) km and half the shorter side in km
const km2px = () => Math.min(W, Hh) / 2 / half;
const sx = (x) => W / 2 + (x - cx) * km2px();
const sy = (y) => Hh / 2 - (y - cy) * km2px();
const ux = (X) => cx + (X - W / 2) / km2px();
const uy = (Y) => cy - (Y - Hh / 2) / km2px();
function zoomAt(f, X = W / 2, Y = Hh / 2) {             // zoom by f, keeping the point under (X, Y) still
  auto = false;                                             // the reader has taken over the view
  const x = ux(X), y = uy(Y);
  half = Math.min(90, Math.max(6, half / f));
  cx = x - (X - W / 2) / km2px(); cy = y + (Y - Hh / 2) / km2px();
  draw();
}

function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = Math.min(2, devicePixelRatio || 1);
  W = r.width; Hh = r.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr);
  draw();
}

function line(pts, close) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(sx(p[0]), sy(p[1])) : ctx.moveTo(sx(p[0]), sy(p[1]))));
  if (close) ctx.closePath();
}

function drawBase() {
  ctx.fillStyle = colors.bg; ctx.fillRect(0, 0, W, Hh);
  // coastline and lakes
  ctx.strokeStyle = colors.soft; ctx.globalAlpha = 0.42; ctx.lineWidth = 1;
  for (const o of D.outlines) {
    ctx.beginPath();
    for (let i = 0; i < o.length; i += 2) { const X = sx(o[i] / 100), Y = sy(o[i + 1] / 100); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
    ctx.stroke();
  }
  // range rings every 10 nm
  ctx.globalAlpha = 1; ctx.strokeStyle = colors.line; ctx.setLineDash([2, 5]);
  ctx.font = '11px "JetBrains Mono", monospace'; ctx.fillStyle = colors.soft;
  for (const nm of [10, 20, 30, 40]) {
    const r = nm * 1.852 * km2px();
    ctx.beginPath(); ctx.arc(sx(0), sy(0), r, 0, Math.PI * 2); ctx.stroke();
    if (sy(0) - r > 14) ctx.fillText(`${nm} nm`, sx(0) + 5, sy(0) - r - 5);
  }
  ctx.setLineDash([]);
  // runways
  ctx.strokeStyle = colors.soft; ctx.globalAlpha = 0.6; ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, 0.06 * km2px());
  for (const r of D.runways) { ctx.beginPath(); ctx.moveTo(sx(r[0] / 100), sy(r[1] / 100)); ctx.lineTo(sx(r[2] / 100), sy(r[3] / 100)); ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.lineCap = 'butt';
  ctx.font = '600 12px "JetBrains Mono", monospace'; ctx.fillStyle = colors.ink;
  for (const p of D.airports || [{icao: D.icao, x: 0, y: 0}]) ctx.fillText(p.icao, sx(p.x / 100) + 14, sy(p.y / 100) + 22);
}

function glyph(p, hd, size, fill, ring) {
  const X = sx(p[0]), Y = sy(p[1]);
  ctx.save(); ctx.translate(X, Y); ctx.rotate(hd);
  ctx.beginPath(); ctx.moveTo(0, -size); ctx.lineTo(size * 0.72, size * 0.8); ctx.lineTo(0, size * 0.38); ctx.lineTo(-size * 0.72, size * 0.8); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  if (ring) { ctx.strokeStyle = colors.bg; ctx.lineWidth = 1.5; ctx.stroke(); }
  ctx.restore();
}

function draw() {
  if (!D || !W) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBase();
  const j = cutoffIndex(), c = j >= 0 ? hour.cutoffs[j] : null;
  const all = j >= 0 ? hour.forecasts[j] : [], fc = all.filter((f) => !hidden(f.i));
  const focus = sel >= 0 ? sel : hover;
  const dim = (i) => (focus >= 0 && i !== focus ? 0.22 : 1);
  const byTrack = new Map(fc.map((f) => [f.i, f]));

  // trails: the last three minutes of every aircraft, and fifteen of the one being followed
  ctx.lineWidth = 1.2; ctx.strokeStyle = colors.soft;
  for (let i = 0; i < hour.tracks.length; i++) {
    if (hidden(i)) continue;
    const tr = hour.tracks[i], pts = [];
    for (let s = T - (i === sel ? 900 : TRAIL_S); s <= T; s += tr.step) { const q = at(tr, s); if (q) pts.push(q); }
    const q = at(tr, T); if (q) pts.push(q);
    if (pts.length < 2 || q?.[3]) continue;
    const own = i === focus;                                // the path already flown: dashed and brighter in focus
    ctx.globalAlpha = own ? 0.8 : 0.45 * dim(i); ctx.lineWidth = own ? 1.8 : 1.2; ctx.setLineDash(own ? [5, 4] : []);
    line(pts); ctx.stroke(); ctx.setLineDash([]);
  }

  // where each aircraft really goes from now to the chosen horizon
  if (showActual) for (const f of fc) {
    const tr = hour.tracks[f.i], pts = [];
    for (let s = T; s <= c + LEAD[hz]; s += tr.step) { const q = at(tr, s); if (q) pts.push(q); else if (pts.length) break; }
    const q = at(tr, c + LEAD[hz]); if (q && pts.length) pts.push(q);
    ctx.globalAlpha = f.i === focus ? 1 : 0.7 * dim(f.i); ctx.strokeStyle = colors.ink; ctx.lineWidth = f.i === focus ? 3 : 1.5;
    ctx.lineJoin = 'round'; line(pts); ctx.stroke();
  }

  // earlier forecasts, checked: a mark where each said the aircraft would be, with a line to where it was at that time
  const marks = [], old = checks();
  for (const [f, k] of old) {
    const q = f.act[k], e = f.err[k], big = f.i === focus, hit = e[0] <= tolKm(), X = sx(f.p[k][0]), Y = sy(f.p[k][1]);
    if (showOld) {                                          // what the first weights had said for the same time
      const r = big ? 4.2 : 2.7, [x, y] = f.o[k];
      ctx.globalAlpha = big ? 0.6 : dim(f.i); ctx.strokeStyle = colors.old; ctx.lineWidth = big ? 1.4 : 0.9;
      if (big) { ctx.setLineDash([3, 3]); line([f.o[k], q]); ctx.stroke(); ctx.setLineDash([]); }
      ctx.globalAlpha = dim(f.i); ctx.strokeRect(sx(x) - r, sy(y) - r, 2 * r, 2 * r);
    }
    ctx.globalAlpha = dim(f.i); ctx.strokeStyle = ctx.fillStyle = hit ? colors.good : colors.miss;
    ctx.lineWidth = big ? 1.6 : 1.1; ctx.setLineDash([3, 3]);
    line([f.p[k], q]); ctx.stroke(); ctx.setLineDash([]);
    if (hit) spot(X, Y, big ? 4.5 : 3.4);
    else { const r = big ? 5 : 3.6; ctx.lineWidth = big ? 2.4 : 2; ctx.beginPath(); ctx.moveTo(X - r, Y - r); ctx.lineTo(X + r, Y + r); ctx.moveTo(X + r, Y - r); ctx.lineTo(X - r, Y + r); ctx.stroke(); }
    if (big) marks.push([X + 9, Y + 4, `said ${MIN[k]} min ago`, hit ? colors.good : colors.miss]);
  }
  const now = old.find(([f]) => f.i === sel);
  if (now) {                                                // where the aircraft being followed was when they came due
    const q = now[0].act[now[1]];
    ctx.globalAlpha = 1; ctx.strokeStyle = colors.ink; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(sx(q[0]), sy(q[1]), 6, 0, 7); ctx.stroke();
  }

  // the newest forecast: a spot at the chosen horizon, and at the nearer ones too for the aircraft in focus
  for (const f of fc) {
    const big = f.i === focus;
    if (big && hz >= 3) {                                   // the 10-minute spread
      ctx.strokeStyle = ctx.fillStyle = colors.hotink;
      ctx.globalAlpha = 0.06; ctx.beginPath(); ctx.arc(sx(f.p[3][0]), sy(f.p[3][1]), f.r * km2px(), 0, 7); ctx.fill();
      ctx.globalAlpha = 0.35; ctx.lineWidth = 1; ctx.stroke();
    }
    for (let k = big ? 0 : hz; k <= hz; k++) {
      ctx.globalAlpha = dim(f.i);
      if (showStraight) { ctx.strokeStyle = colors.soft; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(sx(f.s[k][0]), sy(f.s[k][1]), 3, 0, 7); ctx.stroke(); }
      if (showOld) { const r = big ? 3.8 : 2.7; ctx.fillStyle = colors.old; ctx.fillRect(sx(f.o[k][0]) - r, sy(f.o[k][1]) - r, 2 * r, 2 * r); }
      ctx.fillStyle = colors.hotink; spot(sx(f.p[k][0]), sy(f.p[k][1]), big ? 5 : 3.4);
    }
  }

  // aircraft
  for (let i = 0; i < hour.tracks.length; i++) {
    const tr = hour.tracks[i], q = at(tr, T);
    if (!q || hidden(i)) continue;
    const prev = at(tr, T - tr.step), next = at(tr, T + tr.step);
    const hd = prev ? Math.atan2(q[0] - prev[0], q[1] - prev[1]) : next ? Math.atan2(next[0] - q[0], next[1] - q[1]) : 0;
    ctx.globalAlpha = dim(i) * (q[3] ? 0.5 : 1);
    if (q[3]) { ctx.fillStyle = colors.soft; ctx.beginPath(); ctx.arc(sx(q[0]), sy(q[1]), 1.6, 0, 7); ctx.fill(); continue; }
    glyph(q, hd, i === focus ? 7.5 : byTrack.has(i) ? 5.8 : 4.6, byTrack.has(i) || i === focus ? colors.ink : colors.soft, true);
  }
  // times beside the spots of the aircraft in focus, leaving out any that would overlap
  const f = byTrack.get(focus), used = [];
  ctx.font = '600 11.5px "JetBrains Mono", monospace'; ctx.lineJoin = 'round';
  const write = (X, Y, text, color) => {
    const w = ctx.measureText(text).width;
    // right of the mark, else left of it, else not at all
    X = [X, X - w - 18].find((l) => !used.some(([x, y, v]) => l < x + v + 4 && x < l + w + 4 && Math.abs(y - Y) < 13));
    if (X === undefined) return;
    used.push([X, Y, w]);
    ctx.globalAlpha = 1; ctx.strokeStyle = colors.bg; ctx.lineWidth = 3.5; ctx.strokeText(text, X, Y);
    ctx.fillStyle = color; ctx.fillText(text, X, Y);
  };
  if (f) for (let k = hz; k >= 0; k--) write(sx(f.p[k][0]) + 9, sy(f.p[k][1]) + 4, `in ${MIN[k]} min`, colors.hotink);
  for (const m of marks) write(...m);
  if (f && showOld) for (let k = hz; k >= 0; k--) write(sx(f.o[k][0]) + 9, sy(f.o[k][1]) + 4, `in ${MIN[k]} min`, colors.old);
  ctx.globalAlpha = 1;
  hud(j, c, all);
}

// Fit the view to the aircraft being followed, its forecast, and where it really goes; ease there unless told to snap.
function follow(dt) {
  if (sel < 0 || !auto) return;
  const j = cutoffIndex(), f = j >= 0 ? hour.of[j].get(sel) : null;
  const tr = hour.tracks[sel], pts = [at(tr, T)];
  if (f) {
    pts.push(...f.p.slice(0, hz + 1)); if (showOld) pts.push(...f.o.slice(0, hz + 1));
    for (let s = T; s <= hour.cutoffs[j] + LEAD[hz]; s += 60) pts.push(at(tr, s));
  }
  for (const [g, k] of checks()) if (g.i === sel) { pts.push(g.p[k], g.act[k]); if (showOld) pts.push(g.o[k]); }
  const q = pts.filter(Boolean);
  if (!q.length) return;
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), side = Math.min(W, Hh) || 1;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  // keep clear of the clock above, the legend below, and the zoom buttons and labels on the right
  const small = W < 600, top = small ? 66 : 92, foot = small ? 84 : 48, right = small ? 124 : 134, left = 24;
  const km = Math.max((x1 - x0) / (W - left - right), (y1 - y0) / (Hh - top - foot), 8 / side), to = Math.min(110, km * side / 2);
  const X = (x0 + x1) / 2 + (right - left) / 2 * km, Y = (y0 + y1) / 2 + (top - foot) / 2 * km;
  const w = snap || reduce ? 1 : 1 - Math.exp(-2.5 * dt); snap = false;
  cx += (X - cx) * w; cy += (Y - cy) * w; half += (to - half) * w;
}
// Follow aircraft i, or show all of them with -1. The clock moves only if it is not being forecast now.
function choose(i) {
  const p = hour.planes.find((q) => q.i === i);
  if (i >= 0 && p && (T < p.from || T > p.to)) T = p.from;
  if (i < 0 && sel >= 0) { cx = cy = 0; half = 40; }
  sel = i; hover = -1; auto = snap = true; lastHud = ''; tip.hidden = true;
  const s = $('.rp-plane');
  if (i >= 0 && !p && !s.querySelector(`option[value="${i}"]`)) s.append(new Option(nameOf(hour.tracks[i]), i));
  s.value = i;
  $('[data-t=others]').disabled = i < 0;
  follow(0); draw();
}
// after the aircraft being followed has landed or left, go on to the next one like it
function next() {
  const p = hour.planes.find((q) => q.i === sel);
  if (!p || T < p.to + 60) return;
  const same = hour.planes.filter((q) => q.group === p.group);
  choose((same.find((q) => q.from > p.from && q.to > T + 300) || same[0]).i);
}
function spot(X, Y, r) {                                    // a filled dot in the current colour, edged in the background's
  ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = colors.bg; ctx.lineWidth = 1.2; ctx.stroke();
}

/* ---------- read-outs ---------- */
const fmtClock = (s, withZone) => new Intl.DateTimeFormat('en-US', {timeZone: (D.timezone || ZONES[D.region]), hour: 'numeric', minute: '2-digit', second: withZone === 's' ? '2-digit' : undefined, timeZoneName: withZone ? 'short' : undefined}).format(new Date((hour.start + s) * 1000)).replace(' AM', ' am').replace(' PM', ' pm');
const median = (a) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };

let lastHud = '';
function hud(j, c, fc) {
  const airborne = hour.tracks.reduce((n, tr) => { const q = at(tr, T); return n + (q && !q[3] ? 1 : 0); }, 0);
  const nj = j + 1, next = nj < hour.cutoffs.length ? hour.cutoffs[nj] - T : null;
  const key = [Math.floor(T), j, sel, hover, hz, tolNm, showOld, showOthers].join();
  if (key === lastHud) return; lastHud = key;
  $('.rp-clock').textContent = fmtClock(T, 's');
  $('.rp-date').textContent = new Intl.DateTimeFormat('en-US', {timeZone: (D.timezone || ZONES[D.region]), weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'}).format(new Date((hour.start + T) * 1000));
  $('[data-v=air]').textContent = airborne;
  $('[data-v=fc]').textContent = fc.length;
  $('[data-v=issued]').textContent = c == null ? '–' : fmtClock(c);
  $('[data-v=next]').textContent = next == null ? 'end of the hour' : `in ${Math.floor(next / 60)}:${String(Math.floor(next % 60)).padStart(2, '0')}`;
  accuracy();
  const pct = (T - hour.cutoffs[0]) / (hour.end - hour.cutoffs[0]) * 100, sc = $('.rp-scrub');
  sc.value = Math.round(T); sc.style.setProperty('--p', `${Math.max(0, Math.min(100, pct))}%`);
  sc.setAttribute('aria-valuetext', fmtClock(T, 's'));
  card(fc, c);
}

// share of forecasts within the tolerance at each horizon, over every forecast of the hour that has come due
function accuracy() {
  const tol = tolKm();
  let n = 0;
  $('[data-v=acc]').innerHTML = MIN.map((mm, k) => {
    const d = hour.scores.filter((s) => s.k === k && s.t <= T);
    n += d.length;
    if (!d.length) return `<tr><td>${mm} min</td><td><div class="accbar"><i style="width:0"></i><span>not due yet</span></div></td><td class="n">–</td><td class="n">–</td></tr>`;
    const pm = d.filter((s) => s.m <= tol).length / d.length, ps = d.filter((s) => s.s <= tol).length / d.length, po = d.filter((s) => s.o <= tol).length / d.length;
    const tip = `${Math.round(pm * 100)}% of ${d.length} forecasts within ${tolNm} nm; median error ${median(d.map((s) => s.m)).toFixed(1)} km (step 2,000 ${median(d.map((s) => s.o)).toFixed(1)} km, straight line ${median(d.map((s) => s.s)).toFixed(1)} km)`;
    return `<tr title="${tip}"><td>${mm} min</td><td><div class="accbar"><i style="width:${pm * 100}%"></i><span>${Math.round(pm * 100)}%</span></div></td><td class="n">${Math.round(po * 100)}%</td><td class="n">${Math.round(ps * 100)}%</td></tr>`;
  }).join('');
  $('[data-v=n5]').textContent = n ? `${n.toLocaleString()} forecast points have come due this hour, out of every forecast the model issued.` : 'Each row fills in once its horizon has passed.';
}

function card(fc, c) {
  const el = $('.rp-card'), i = sel >= 0 ? sel : hover;
  el.classList.toggle('picked', sel >= 0);
  if (i < 0) { el.hidden = true; return; }
  const tr = hour.tracks[i], q = at(tr, T), f = fc.find((x) => x.i === i);
  el.hidden = false;
  if (tr.ty && q && !q[3]) q.type = `${tr.ty} · `;
  let h = `<div class="rp-card-h"><b class="mono">${nameOf(tr)}</b><span>${q ? (q[3] ? 'on the ground' : `${q.type || ''}${Math.round(q[2] / 100) * 100} ft`) : 'not heard now'}</span></div>`;
  if (f) {
    h += '<table><tr><th>said</th><th>miss</th><th class="n">2,000</th><th class="n">straight</th></tr>';
    MIN.slice(0, hz + 1).forEach((mm, k) => {
      const d = dueIndex(k), e = d >= 0 ? hour.of[d].get(i)?.err[k] : null;
      const nm = (v) => (v / 1.852).toFixed(1), ok = e && e[0] <= tolKm();
      h += `<tr><td>${mm} min ago</td><td>${e ? `<span class="st ${ok ? 'hit' : 'miss'}">${ok ? '✓' : '✗'}</span> ${nm(e[0])}` : '<span class="soft">–</span>'}</td><td class="n">${e ? nm(e[2]) : '–'}</td><td class="n">${e ? nm(e[1]) : '–'}</td></tr>`;
    });
    h += `</table><p>Nautical miles between where each earlier forecast said the aircraft would be and where it was. The pink spots are the newest forecast, made at ${fmtClock(c)}.</p>`;
  } else h += '<p>No forecast for this aircraft at the last cutoff: the model forecasts aircraft airborne and heard in the minute before it.</p>';
  el.innerHTML = h;
}

/* ---------- loop and controls ---------- */
function frame(now) {
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
  if (playing && visible && hour) {
    T += dt * speed;
    if (T > hour.end) { T = hour.cutoffs[0]; snap = true; }
    if (sel >= 0) next();
  }
  if (visible && hour) { follow(dt); draw(); }
  requestAnimationFrame(frame);
}

async function pick(region, h = 0) {
  root.classList.add('loading');
  D = await load(region);
  hour = D.hours[h]; T = hour.cutoffs[0] + (reduce ? 420 : 0); sel = hover = -1; lastHud = '';
  root.querySelectorAll('[data-region]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.region === region)));
  const s = $('.rp-hour');
  s.innerHTML = D.hours.map((x, k) => {
    const a = fmtClockAt(x, x.cutoffs[0]), b = fmtClockAt(x, x.cutoffs[0] + 3600);
    return `<option value="${k}">${x.label.split(' · ')[0]} · ${a}–${b}</option>`;
  }).join('');
  s.value = h;
  const sc = $('.rp-scrub'); sc.min = hour.cutoffs[0]; sc.max = hour.end;
  $('.rp-name').textContent = `${D.name} · ${(D.airports || [{icao: D.icao}]).map((p) => p.icao).join(' ')}`;
  $('.rp-held').innerHTML = D.held_out === 'date'
    ? '<b>Held out by date.</b> The Bay Area was one of the training regions, but training skipped these days: the test month, 14 Nov to 13 Dec 2026.'
    : '<b>Held out by airspace.</b> The model never trained on any traffic inside this airport\'s circle.';
  $('.rp-t0').textContent = fmtClockAt(hour, hour.cutoffs[0]); $('.rp-t1').textContent = fmtClockAt(hour, hour.end);
  const list = $('.rp-plane');
  list.replaceChildren(new Option('All aircraft', -1), ...GROUPS.map((g) => {
    const o = document.createElement('optgroup'); o.label = g;
    o.append(...hour.planes.filter((p) => p.group === g).map((p) => new Option([nameOf(hour.tracks[p.i]), hour.tracks[p.i].ty, fmtClockAt(hour, p.from)].filter(Boolean).join(' · '), p.i)));
    return o;
  }).filter((o) => o.children.length));
  cx = cy = 0; half = 40;
  root.classList.remove('loading');
  // start on the first airliner to arrive that is forecast for at least fifteen minutes
  const airliner = (p) => /^(A[123]|B[37]|BCS|CRJ|E[127])/.test(hour.tracks[p.i].ty);
  choose((hour.planes.find((p) => p.group === GROUPS[0] && p.n >= 15 && airliner(p)) || hour.planes[0] || {i: -1}).i);
}
const fmtClockAt = (x, s) => new Intl.DateTimeFormat('en-US', {timeZone: (D.timezone || ZONES[D.region]), hour: 'numeric', minute: '2-digit'}).format(new Date((x.start + s) * 1000)).replace(' AM', ' am').replace(' PM', ' pm');

function setPlaying(p) {
  playing = p; const b = $('.rp-play');
  b.setAttribute('aria-pressed', String(p)); b.setAttribute('aria-label', p ? 'Pause' : 'Play');
  b.innerHTML = p ? '<svg viewBox="0 0 16 16" width="14" height="14"><rect x="3" y="2" width="3.6" height="12" rx="1" fill="currentColor"/><rect x="9.4" y="2" width="3.6" height="12" rx="1" fill="currentColor"/></svg>'
                  : '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.2v11.6L13.6 8z" fill="currentColor"/></svg>';
}

root.querySelectorAll('[data-region]').forEach((b) => b.addEventListener('click', () => pick(b.dataset.region)));
$('.rp-plane').addEventListener('change', (e) => choose(+e.target.value));
$('.rp-hour').addEventListener('change', (e) => pick(D.region, +e.target.value));
$('.rp-play').addEventListener('click', () => setPlaying(!playing));
$('.rp-speed').addEventListener('change', (e) => { speed = +e.target.value; });
$('.rp-scrub').addEventListener('input', (e) => { T = +e.target.value; snap = true; follow(0); draw(); });
const home = () => { auto = snap = true; if (sel < 0) { cx = cy = 0; half = 40; } follow(0); draw(); };
const seek = (ds) => { T = Math.max(hour.cutoffs[0], Math.min(hour.end, T + ds)); lastHud = ''; follow(0); draw(); };
$('[data-seek=back]').addEventListener('click', () => seek(-60));
$('[data-seek=fwd]').addEventListener('click', () => seek(60));
root.addEventListener('keydown', (e) => {
  if (!hour || e.target.matches('select, input[type=checkbox]') || e.altKey || e.ctrlKey || e.metaKey) return;
  const k = e.key, pan = half * 0.15;
  const act = {' ': () => setPlaying(!playing), k: () => setPlaying(!playing),
    ArrowLeft: () => seek(e.shiftKey ? -300 : -60), ArrowRight: () => seek(e.shiftKey ? 300 : 60),
    ArrowUp: () => { auto = false; cy += pan; draw(); }, ArrowDown: () => { auto = false; cy -= pan; draw(); },
    '+': () => zoomAt(1.4), '=': () => zoomAt(1.4), '-': () => zoomAt(1 / 1.4), '0': home}[k];
  if (!act || (k === ' ' && e.target.matches('button'))) return;
  if (e.target.matches('input[type=range]') && k.startsWith('Arrow') && !k.endsWith('Up') && !k.endsWith('Down')) return;
  e.preventDefault(); act();
});
$('[data-t=others]').addEventListener('change', (e) => { showOthers = e.target.checked; draw(); });
$('[data-t=actual]').addEventListener('change', (e) => { showActual = e.target.checked; draw(); });
$('[data-t=old]').addEventListener('change', (e) => { showOld = e.target.checked; $('.rp-legend .old').hidden = !showOld; draw(); });
$('[data-t=straight]').addEventListener('change', (e) => { showStraight = e.target.checked; draw(); });
root.querySelectorAll('[data-hz]').forEach((b) => b.addEventListener('click', () => {
  hz = +b.dataset.hz; lastHud = '';
  root.querySelectorAll('[data-hz]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  draw();
}));
root.querySelectorAll('[data-tol]').forEach((b) => b.addEventListener('click', () => {
  tolNm = +b.dataset.tol; lastHud = '';
  root.querySelectorAll('[data-tol]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  draw();
}));
$('[data-z=in]').addEventListener('click', () => zoomAt(1.4));
$('[data-z=out]').addEventListener('click', () => zoomAt(1 / 1.4));
$('[data-z=home]').addEventListener('click', home);

// pan with a drag, zoom with the wheel, a pinch or a double-click
const pointers = new Map();
let drag = null, moved = false, pinch = null;
const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, local(e));
  moved = false;
  if (pointers.size === 1) drag = {p: local(e), cx, cy};
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = {d: Math.hypot(a[0] - b[0], a[1] - b[1]), half}; drag = null; }
});
canvas.addEventListener('pointerup', (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; if (!pointers.size) { drag = null; canvas.classList.remove('grab'); } });
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinch = null; drag = null; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); const [X, Y] = local(e); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), X, Y); }, {passive: false});
canvas.addEventListener('dblclick', (e) => { const [X, Y] = local(e); zoomAt(1.6, X, Y); });

function nearest(e) {
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  let best = -1, bd = 14;
  hour.tracks.forEach((tr, i) => { const q = at(tr, T); if (!q || q[3] || hidden(i)) return; const d = Math.hypot(sx(q[0]) - mx, sy(q[1]) - my); if (d < bd) { bd = d; best = i; } });
  return [best, mx, my];
}
canvas.addEventListener('pointermove', (e) => {
  if (!hour) return;
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, local(e));
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    zoomAt(pinch.half / half * d / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); moved = true; return;
  }
  if (drag) {
    const [X, Y] = local(e), dx = X - drag.p[0], dy = Y - drag.p[1];
    if (moved || Math.hypot(dx, dy) > 4) {
      moved = true; auto = false; canvas.classList.add('grab'); tip.hidden = true;
      cx = drag.cx - dx / km2px(); cy = drag.cy + dy / km2px(); draw(); return;
    }
  }
  const [i, mx, my] = nearest(e);
  hover = i; canvas.style.cursor = i >= 0 ? 'pointer' : '';
  if (i >= 0) {
    const q = at(hour.tracks[i], T);
    tip.hidden = false; tip.textContent = `${nameOf(hour.tracks[i])} · ${Math.round(q[2] / 100) * 100} ft`;
    tip.style.left = `${mx + 14}px`; tip.style.top = `${my - 10}px`;
  } else tip.hidden = true;
  if (!playing) draw();
});
canvas.addEventListener('pointerleave', () => { hover = -1; tip.hidden = true; if (!playing) draw(); });
canvas.addEventListener('click', (e) => { if (!hour || moved) return; const [i] = nearest(e); if (i >= 0 && i !== sel) choose(i); });

new ResizeObserver(resize).observe(canvas);
new IntersectionObserver((es) => { visible = es[0].isIntersecting; }).observe(root);
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { readColors(); draw(); });
readColors();
setPlaying(playing);
pick('sea');
requestAnimationFrame(frame);
})();
