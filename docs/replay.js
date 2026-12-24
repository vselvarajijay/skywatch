/* Airspace replay: one busy hour at a held-out airport, with Skywatch-1's forecasts issued every 5 minutes.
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
const TRAIL_S = 180, GAP = 3;                                 // trail length; a gap of more than 3 steps breaks a track
const cache = {};
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

let D = null, hour = null, T = 0, playing = !reduce, speed = 30, last = 0, visible = true;
let half = 40, sel = -1, hover = -1, showActual = true, showStraight = false, hz = 2;
let W = 0, Hh = 0, dpr = 1, colors = {};

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  colors = {bg: v('--bg'), ink: v('--ink'), soft: v('--soft'), line: v('--line'), hot: v('--hot'), hotink: v('--hotink')};
}

/* ---------- data ---------- */
async function load(region) {
  if (!cache[region]) {
    const r = await fetch(`assets/replay/${region}.json`);
    cache[region] = prepare(await r.json());
  }
  return cache[region];
}

function prepare(d) {
  for (const h of d.hours) {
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
      for (const f of row) {
        f.p = toPts(f.p); f.s = toPts(f.s);
        const tr = h.tracks[f.i];
        f.start = at(tr, c - 10);
        f.err = LEAD.map((L, k) => { const q = at(tr, c + L); return q ? [Math.hypot(f.p[k][0] - q[0], f.p[k][1] - q[1]), Math.hypot(f.s[k][0] - q[0], f.s[k][1] - q[1])] : null; });
        f.err.forEach((e, k) => { if (e) h.scores.push({t: c + LEAD[k], k, m: e[0], s: e[1]}); });
      }
    });
    h.scores.sort((a, b) => a.t - b.t);
    h.end = h.cutoffs[h.cutoffs.length - 1] + 300;
  }
  return d;
}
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

/* ---------- drawing ---------- */
const sx = (x) => W / 2 + x / half * Math.min(W, Hh) / 2;
const sy = (y) => Hh / 2 - y / half * Math.min(W, Hh) / 2;
const km2px = () => Math.min(W, Hh) / 2 / half;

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
  ctx.strokeStyle = colors.ink; ctx.globalAlpha = 0.75; ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, 0.06 * km2px());
  for (const r of D.runways) { ctx.beginPath(); ctx.moveTo(sx(r[0] / 100), sy(r[1] / 100)); ctx.lineTo(sx(r[2] / 100), sy(r[3] / 100)); ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.lineCap = 'butt';
  ctx.font = '600 12px "JetBrains Mono", monospace'; ctx.fillStyle = colors.ink;
  ctx.fillText(D.icao, sx(0) + 14, sy(0) + 22);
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
  const fc = j >= 0 ? hour.forecasts[j] : [];
  const focus = sel >= 0 ? sel : hover;
  const dim = (i) => (focus >= 0 && i !== focus ? 0.22 : 1);
  const byTrack = new Map(fc.map((f) => [f.i, f]));

  // trails: the last three minutes of every aircraft
  ctx.lineWidth = 1.2; ctx.strokeStyle = colors.soft;
  for (let i = 0; i < hour.tracks.length; i++) {
    const tr = hour.tracks[i], pts = [];
    for (let s = T - TRAIL_S; s <= T; s += tr.step) { const q = at(tr, s); if (q) pts.push(q); }
    const q = at(tr, T); if (q) pts.push(q);
    if (pts.length < 2 || q?.[3]) continue;
    ctx.globalAlpha = 0.45 * dim(i); line(pts); ctx.stroke();
  }

  // forecasts of the latest cutoff
  for (const f of fc) {
    const a = dim(f.i);
    if (!f.start) continue;
    const tr = hour.tracks[f.i];
    if (showActual) {                                     // where it really went over the forecast's 15 minutes
      const pts = [];
      for (let s = c - 10; s <= c + LEAD[hz] + 1; s += tr.step) { const q = at(tr, s); if (q) pts.push(q); else if (pts.length) break; }
      ctx.globalAlpha = 0.55 * a; ctx.strokeStyle = colors.ink; ctx.lineWidth = 1; ctx.setLineDash([1.5, 3]);
      line(pts); ctx.stroke(); ctx.setLineDash([]);
    }
    if (showStraight) {
      ctx.globalAlpha = 0.6 * a; ctx.strokeStyle = colors.soft; ctx.lineWidth = 1.2; ctx.setLineDash([6, 5]);
      line([f.start, f.s[hz]]); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.globalAlpha = (focus >= 0 ? (f.i === focus ? 1 : 0.25) : 0.85);
    ctx.strokeStyle = colors.hotink; ctx.lineWidth = f.i === focus ? 2.4 : 1.6;
    line([f.start, ...f.p.slice(0, hz + 1)]); ctx.stroke();
    ctx.fillStyle = colors.hotink;
    for (const p of f.p.slice(0, hz + 1)) { ctx.beginPath(); ctx.arc(sx(p[0]), sy(p[1]), f.i === focus ? 3 : 2, 0, 7); ctx.fill(); }
    if (f.i === focus && hz >= 3) {                         // the 10-minute spread
      const r = f.r * km2px();
      ctx.globalAlpha = 0.14; ctx.beginPath(); ctx.arc(sx(f.p[3][0]), sy(f.p[3][1]), r, 0, 7); ctx.fill();
      ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.stroke();
    }
    // where the model expected the aircraft to be now
    const g = ghost(f, c);
    if (g) {
      ctx.globalAlpha = (focus >= 0 && f.i !== focus ? 0.25 : 1);
      ctx.strokeStyle = colors.hotink; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(sx(g[0]), sy(g[1]), 4.2, 0, 7); ctx.stroke();
    }
  }

  // aircraft
  for (let i = 0; i < hour.tracks.length; i++) {
    const tr = hour.tracks[i], q = at(tr, T);
    if (!q) continue;
    const prev = at(tr, T - tr.step), next = at(tr, T + tr.step);
    const hd = prev ? Math.atan2(q[0] - prev[0], q[1] - prev[1]) : next ? Math.atan2(next[0] - q[0], next[1] - q[1]) : 0;
    ctx.globalAlpha = dim(i) * (q[3] ? 0.5 : 1);
    if (q[3]) { ctx.fillStyle = colors.soft; ctx.beginPath(); ctx.arc(sx(q[0]), sy(q[1]), 1.6, 0, 7); ctx.fill(); continue; }
    glyph(q, hd, i === focus ? 7.5 : byTrack.has(i) ? 5.8 : 4.6, byTrack.has(i) || i === focus ? colors.ink : colors.soft, true);
  }
  ctx.globalAlpha = 1;
  hud(j, c, fc);
}

function ghost(f, c) {
  const dt = T - c;
  if (dt < 0 || dt > LEAD[hz]) return null;
  const ts = [-10, ...LEAD], ps = [f.start, ...f.p];
  for (let k = 0; k < ts.length - 1; k++) {
    if (dt <= ts[k + 1]) { const w = (dt - ts[k]) / (ts[k + 1] - ts[k]); return [ps[k][0] + (ps[k + 1][0] - ps[k][0]) * w, ps[k][1] + (ps[k + 1][1] - ps[k][1]) * w]; }
  }
  return null;
}

/* ---------- read-outs ---------- */
const fmtClock = (s, withZone) => new Intl.DateTimeFormat('en-US', {timeZone: (D.timezone || ZONES[D.region]), hour: 'numeric', minute: '2-digit', second: withZone === 's' ? '2-digit' : undefined, timeZoneName: withZone ? 'short' : undefined}).format(new Date((hour.start + s) * 1000)).replace(' AM', ' am').replace(' PM', ' pm');
const median = (a) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };

let lastHud = '';
function hud(j, c, fc) {
  const airborne = hour.tracks.reduce((n, tr) => { const q = at(tr, T); return n + (q && !q[3] ? 1 : 0); }, 0);
  const next = j + 1 < hour.cutoffs.length ? hour.cutoffs[j + 1] - T : null;
  const done = hour.scores.filter((s) => s.t <= T && s.k === hz);
  const m = median(done.map((s) => s.m)), st = median(done.map((s) => s.s));
  const key = [Math.floor(T), j, sel, hover, hz].join();
  if (key === lastHud) return; lastHud = key;
  $('.rp-clock').textContent = fmtClock(T, 's');
  $('.rp-date').textContent = new Intl.DateTimeFormat('en-US', {timeZone: (D.timezone || ZONES[D.region]), weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'}).format(new Date((hour.start + T) * 1000));
  $('[data-v=air]').textContent = airborne;
  $('[data-v=fc]').textContent = fc.length;
  $('[data-v=issued]').textContent = c == null ? '–' : fmtClock(c);
  $('[data-v=next]').textContent = next == null ? 'end of the hour' : `in ${Math.floor(next / 60)}:${String(Math.floor(next % 60)).padStart(2, '0')}`;
  $('[data-v=m5]').textContent = done.length ? `${m.toFixed(1)} km` : '–';
  $('[data-v=s5]').textContent = done.length ? `${st.toFixed(1)} km` : '–';
  $('[data-v=hz]').textContent = `${[1, 2, 5, 10, 15][hz]}-minute error, this hour`;
  $('[data-v=n5]').textContent = done.length ? `median of ${done.length.toLocaleString()} forecasts that have come due` : `scores appear ${[1, 2, 5, 10, 15][hz]} minutes after the first forecast`;
  const pct = (T - hour.cutoffs[0]) / (hour.end - hour.cutoffs[0]) * 100;
  $('.rp-progress i').style.width = `${Math.max(0, Math.min(100, pct))}%`;
  $('.rp-scrub').value = Math.round(T);
  card(fc, c);
}

function card(fc, c) {
  const el = $('.rp-card'), i = sel >= 0 ? sel : hover;
  if (i < 0) { el.hidden = true; return; }
  const tr = hour.tracks[i], q = at(tr, T), f = fc.find((x) => x.i === i);
  el.hidden = false;
  let h = `<div class="rp-card-h"><b class="mono">${tr.id.toUpperCase()}</b><span>${q ? (q[3] ? 'on the ground' : `${Math.round(q[2] / 100) * 100} ft`) : 'not heard now'}</span></div>`;
  if (f) {
    h += '<table><tr><th>ahead</th><th class="n">model</th><th class="n">straight</th></tr>';
    [1, 2, 5, 10, 15].forEach((mm, k) => {
      const e = f.err[k], ready = c + LEAD[k] <= T;
      h += `<tr><td>${mm} min</td><td class="n hot">${e && ready ? e[0].toFixed(1) + ' km' : ready ? 'n/a' : '…'}</td><td class="n">${e && ready ? e[1].toFixed(1) + ' km' : ready ? 'n/a' : '…'}</td></tr>`;
    });
    h += '</table><p>Error of the forecast issued at ' + fmtClock(c) + ', filled in as each horizon passes.</p>';
  } else h += '<p>No forecast for this aircraft at the last cutoff: the model forecasts aircraft airborne and heard in the minute before it.</p>';
  el.innerHTML = h;
}

/* ---------- loop and controls ---------- */
function frame(now) {
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
  if (playing && visible && hour) {
    T += dt * speed;
    if (T > hour.end) T = hour.cutoffs[0];
  }
  if (visible) draw();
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
  $('.rp-name').textContent = `${D.name} · ${D.icao}`;
  root.classList.remove('loading');
  draw();
}
const fmtClockAt = (x, s) => new Intl.DateTimeFormat('en-US', {timeZone: (D.timezone || ZONES[D.region]), hour: 'numeric', minute: '2-digit'}).format(new Date((x.start + s) * 1000)).replace(' AM', ' am').replace(' PM', ' pm');

function setPlaying(p) {
  playing = p; const b = $('.rp-play');
  b.setAttribute('aria-pressed', String(p)); b.setAttribute('aria-label', p ? 'Pause' : 'Play');
  b.innerHTML = p ? '<svg viewBox="0 0 16 16" width="14" height="14"><rect x="3" y="2" width="3.6" height="12" rx="1" fill="currentColor"/><rect x="9.4" y="2" width="3.6" height="12" rx="1" fill="currentColor"/></svg>'
                  : '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.2v11.6L13.6 8z" fill="currentColor"/></svg>';
}

root.querySelectorAll('[data-region]').forEach((b) => b.addEventListener('click', () => pick(b.dataset.region)));
$('.rp-hour').addEventListener('change', (e) => pick(D.region, +e.target.value));
$('.rp-play').addEventListener('click', () => setPlaying(!playing));
$('.rp-speed').addEventListener('change', (e) => { speed = +e.target.value; });
$('.rp-scrub').addEventListener('input', (e) => { T = +e.target.value; draw(); });
$('[data-t=actual]').addEventListener('change', (e) => { showActual = e.target.checked; draw(); });
$('[data-t=straight]').addEventListener('change', (e) => { showStraight = e.target.checked; draw(); });
root.querySelectorAll('[data-hz]').forEach((b) => b.addEventListener('click', () => {
  hz = +b.dataset.hz; lastHud = '';
  root.querySelectorAll('[data-hz]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  draw();
}));
$('[data-z=in]').addEventListener('click', () => { half = Math.max(15, half / 1.4); draw(); });
$('[data-z=out]').addEventListener('click', () => { half = Math.min(80, half * 1.4); draw(); });

function nearest(e) {
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  let best = -1, bd = 14;
  hour.tracks.forEach((tr, i) => { const q = at(tr, T); if (!q || q[3]) return; const d = Math.hypot(sx(q[0]) - mx, sy(q[1]) - my); if (d < bd) { bd = d; best = i; } });
  return [best, mx, my];
}
canvas.addEventListener('pointermove', (e) => {
  if (!hour) return;
  const [i, mx, my] = nearest(e);
  hover = i; canvas.style.cursor = i >= 0 ? 'pointer' : 'default';
  if (i >= 0) {
    const q = at(hour.tracks[i], T);
    tip.hidden = false; tip.textContent = `${hour.tracks[i].id.toUpperCase()} · ${Math.round(q[2] / 100) * 100} ft`;
    tip.style.left = `${mx + 14}px`; tip.style.top = `${my - 10}px`;
  } else tip.hidden = true;
  if (!playing) draw();
});
canvas.addEventListener('pointerleave', () => { hover = -1; tip.hidden = true; if (!playing) draw(); });
canvas.addEventListener('click', (e) => { if (!hour) return; const [i] = nearest(e); sel = i === sel ? -1 : i; lastHud = ''; draw(); });

new ResizeObserver(resize).observe(canvas);
new IntersectionObserver((es) => { visible = es[0].isIntersecting; }).observe(root);
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { readColors(); draw(); });
readColors();
setPlaying(playing);
pick('sea');
requestAnimationFrame(frame);
})();
