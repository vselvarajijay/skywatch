// Skywatch Sim: the page. The engine (engine.html, in a hidden frame) holds the recording and the forecasts and
// paints the three canvases; this file holds the clock, the flight, the cameras and the controls.
(() => {
  const $ = id => document.getElementById(id);
  const RIGHT_NM = 3;                       // the same line between right and wrong as the project site's replay
  const RATES = [1, 5, 15, 30];
  const AHEAD = [1, 5, 10, 15];
  const DURATION = 10799;
  // Where to start: flights the model reads well and flights it does not. Times are seconds after noon.
  const SCENES = [
    {id: 'a5d623', at: 1350, name: 'UAL1375, landing at SFO'},
    {id: '899037', at: 10260, name: 'EVA018, Boeing 777 into SFO'},
    {id: 'a211ef', at: 8640, name: 'SWA2988, landing at Oakland'},
    {id: 'acfc6b', at: 7680, name: 'SKW6007, departing SFO for Monterey'},
    {id: 'a06e11', at: 7320, name: 'DAL1254, departing San Jose'},
    {id: 'c066fb', at: 4740, name: 'ACA564, arriving from Vancouver'},
  ];
  const stage = $('stage'), flight = $('flight'), seek = $('seek'), play = $('play');
  const query = new URLSearchParams(location.search);
  const wanted = SCENES.find(s => s.id === query.get('flight')) || SCENES[0];
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const number = (key, fallback, allowed) => {
    const v = Number(query.get(key));
    return query.has(key) && Number.isFinite(v) && (!allowed || allowed.includes(v)) ? v : fallback;
  };
  let sim = null, playing = false, dirty = true, last = 0;
  let id = /^[0-9a-f]{6}$/.test(query.get('flight') || '') ? query.get('flight') : wanted.id;
  let time = clamp(number('t', wanted.at), 0, DURATION);
  let ahead = number('ahead', 5, AHEAD), rate = number('speed', 5, RATES);
  let compare = false;
  let mapView = {radiusNm: null, lat: null, lon: null}, radius = 20, scenery = -1, lostFor = 0, listed = '';
  const look = {cockpit: {yaw: 0, pitch: 0, zoom: 1}, chase: {yaw: 0, pitch: 0, zoom: 1}};

  const clock = t => {
    const s = Math.floor(t), h = 12 + Math.floor(s / 3600);
    return `${h > 12 ? h - 12 : h}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')} pm`;
  };
  function segment(box, values, text, get, set) {
    for (const v of values) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = text(v);
      b.onclick = () => { set(v); mark(); dirty = true; };
      box.append(b);
    }
    const mark = () => [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', String(values[i] === get())));
    mark();
  }
  segment($('ahead'), AHEAD, v => `${v} min`, () => ahead, v => { ahead = v; mapView.radiusNm = null; });
  segment($('rate'), RATES, v => `${v}×`, () => rate, v => { rate = v; });

  // The same moment forecast by the first public weights, drawn beside the current ones.
  async function setCompare(on) {
    const b = $('compare');
    if (on) {
      b.disabled = true;
      try { await sim.loadOlder(); } catch { on = false; } finally { b.disabled = false; }
    }
    compare = on; dirty = true;
    b.setAttribute('aria-pressed', String(on)); $('key-older').hidden = !on;
    document.body.classList.toggle('comparing', on);
  }
  $('compare').onclick = () => setCompare(!compare);

  // ---- flights ----
  function listFlights() {
    const now = sim.flights(time), key = now.map(f => f.id).join() + id;
    if (key === listed || document.activeElement === flight) return;
    listed = key;
    const group = (label, options) => {
      const g = document.createElement('optgroup');
      g.label = label;
      for (const [text, value] of options) g.append(new Option(text, value));
      return g;
    };
    const air = now.map(f => [[f.callsign, f.from || f.to ? `${f.from || '?'} → ${f.to || '?'}` : f.aircraft].filter(Boolean).join(' · '), f.id]);
    flight.replaceChildren(group('Start here', SCENES.map((s, i) => [s.name, `scene${i}`])), group('In the air now', air));
    const scene = SCENES.findIndex(s => s.id === id);
    flight.value = scene >= 0 ? `scene${scene}` : id;
  }
  function choose(next, at = time) {
    id = next; time = at; listed = '';
    mapView = {radiusNm: null, lat: null, lon: null}; $('recentre').hidden = true;
    for (const v of Object.values(look)) Object.assign(v, {yaw: 0, pitch: 0, zoom: 1});
    lostFor = 0; dirty = true;
  }
  flight.onchange = () => {
    const scene = flight.value.startsWith('scene') && SCENES[+flight.value.slice(5)];
    flight.blur();
    if (scene) choose(scene.id, scene.at); else choose(flight.value);
  };

  // ---- views ----
  // Which view stands in which place (m the large one, a and b the small ones), how the places are arranged, and
  // the share each takes. All of it is the visitor's to change, and is kept in this browser.
  const VIEWS = ['map', 'cockpit', 'chase'], LAYOUTS = ['left', 'right', 'top', 'columns'], KEPT = 'skywatch-sim-layout';
  const FIRST = {m: 'chase', a: 'map', b: 'cockpit'};
  const SHARE = {left: [0.69, 0.5], right: [0.69, 0.5], top: [0.66, 0.5], columns: [0.34, 0.5], columns2: [0.5, 0.5], phone: [0.74, 0.5]};
  const LIMIT = [0.15, 0.88], phone = matchMedia('(max-width:760px)');
  let layout = 'left', slots = {...FIRST}, shares = {}, heights = {}, hidden = [];
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT)) || {};
    if (LAYOUTS.includes(kept.layout)) layout = kept.layout;
    if (VIEWS.every(v => Object.values(kept.slots || {}).includes(v))) slots = {m: kept.slots.m, a: kept.slots.a, b: kept.slots.b};
    for (const k of Object.keys(SHARE)) if (kept.shares?.[k]?.length === 2 && kept.shares[k].every(v => v >= LIMIT[0] && v <= LIMIT[1])) shares[k] = kept.shares[k];
    for (const k of ['wide', 'phone']) if (kept.heights?.[k] >= 240 && kept.heights[k] <= 2400) heights[k] = kept.heights[k];
    if (Array.isArray(kept.hidden)) hidden = VIEWS.filter(v => kept.hidden.includes(v) && v !== slots.m);   // the large view always shows
  } catch { /* nothing kept, or storage is off */ }
  const visible = () => ['m', 'a', 'b'].map(k => slots[k]).filter(v => !hidden.includes(v));
  const arrangement = () => phone.matches ? 'phone' : layout === 'columns' && visible().length === 2 ? 'columns2' : layout, room = () => phone.matches ? 'phone' : 'wide';
  const share = () => shares[arrangement()] || SHARE[arrangement()];

  function arrange(keep = true) {
    const shown = phone.matches ? 'top' : layout, [m, a] = share(), fr = v => `${(v * 100).toFixed(2)}fr`;
    stage.dataset.layout = shown; stage.dataset.main = slots.m;
    for (const [k, v] of Object.entries({m, r: 1 - m, a, b: 1 - a, ra: (1 - m) * a, rb: (1 - m) * (1 - a)})) stage.style.setProperty(`--${k}`, fr(v));
    if (heights[room()]) stage.style.setProperty('--height', `${heights[room()]}px`); else stage.style.removeProperty('--height');
    const seen = visible();
    stage.dataset.count = String(seen.length);
    $('bar-main').hidden = seen.length < 2; $('bar-small').hidden = seen.length < 3;
    for (const b of $('shown').children) {
      const on = seen.includes(b.dataset.show);
      b.setAttribute('aria-pressed', String(on)); b.disabled = on && seen.length === 1;
      b.title = b.disabled ? 'The last view stays' : `${on ? 'Hide' : 'Show'} this view`;
    }
    for (const name of VIEWS) {
      const slot = ['m', 'a', 'b'][seen.indexOf(name)];
      const v = stage.querySelector(`[data-view=${name}]`), b = v.querySelector('.name'), main = slot === 'm';
      v.hidden = !slot; v.dataset.slot = slot || ''; v.classList.toggle('main', main);
      if (main) b.removeAttribute('aria-label'); else b.setAttribute('aria-label', `Enlarge ${b.textContent}`);
    }
    $('bar-main').setAttribute('aria-orientation', shown === 'top' ? 'horizontal' : 'vertical');
    $('bar-small').setAttribute('aria-orientation', shown === 'top' || shown === 'columns' ? 'vertical' : 'horizontal');
    [m, a].forEach((v, i) => $(i ? 'bar-small' : 'bar-main').setAttribute('aria-valuenow', String(Math.round(v * 100))));
    $('bar-height').setAttribute('aria-valuenow', String(Math.round(stage.clientHeight)));
    $('bar-height').setAttribute('aria-valuemin', '240'); $('bar-height').setAttribute('aria-valuemax', '2400');
    for (const b of $('layout').children) b.setAttribute('aria-pressed', String(b.dataset.layout === layout));
    $('reset').hidden = layout === 'left' && !Object.keys(shares).length && !Object.keys(heights).length && !hidden.length && Object.keys(FIRST).every(k => slots[k] === FIRST[k]);
    dirty = true;
    if (keep) try { localStorage.setItem(KEPT, JSON.stringify({layout, slots, shares, heights, hidden})); } catch { /* storage is off */ }
  }
  function swap(one, two) {
    const at = name => Object.keys(slots).find(k => slots[k] === name), a = at(one), b = at(two);
    slots[a] = two; slots[b] = one; arrange();
  }
  function show(name, on) {
    if (!on && visible().length === 1) return;
    hidden = hidden.filter(v => v !== name);
    if (!on) hidden.push(name);
    if (!on && slots.m === name) swap(name, visible()[0]); else arrange();      // the next view becomes the large one
  }
  for (const b of $('shown').children) b.onclick = () => show(b.dataset.show, hidden.includes(b.dataset.show));
  for (const v of stage.querySelectorAll('.view')) v.querySelector('.hide').onclick = () => show(v.dataset.view, false);
  for (const b of $('layout').children) b.onclick = () => { layout = b.dataset.layout; arrange(); };
  $('reset').onclick = () => { layout = 'left'; slots = {...FIRST}; shares = {}; heights = {}; hidden = []; arrange(); };
  phone.addEventListener('change', () => arrange(false));
  hidden = hidden.filter(v => v !== query.get('view'));
  if (VIEWS.includes(query.get('view')) && query.get('view') !== slots.m) {
    const k = Object.keys(slots).find(q => slots[q] === query.get('view'));
    slots[k] = slots.m; slots.m = query.get('view');
  }
  arrange(false);

  // The bars in the gaps: drag, or use the arrow keys; double-click puts one back.
  function setShare(i, v) { const next = [...share()]; next[i] = clamp(v, ...LIMIT); shares[arrangement()] = next; arrange(); }
  function setHeight(v) { heights[room()] = Math.round(clamp(v, 240, 2400)); arrange(); }
  ['bar-main', 'bar-small', 'bar-height'].forEach((name, i) => {
    const bar = $(name), upright = () => bar.getAttribute('aria-orientation') === 'vertical';
    let from = null;
    bar.addEventListener('pointerdown', e => {
      if (e.button) return;
      bar.setPointerCapture(e.pointerId); bar.classList.add('on'); stage.classList.add('resizing');
      const box = v => stage.querySelector(`[data-slot=${v}]`).getBoundingClientRect(), side = upright() ? 'width' : 'height';
      // the space the bar divides, and which way the first share grows
      const [one, two] = i ? ['a', 'b'] : ['m', 'a'], first = box(one)[side];
      const total = i || stage.dataset.layout !== 'columns' || stage.dataset.count === '2' ? first + box(two)[side] : first + box('a')[side] + box('b')[side];
      from = {at: upright() ? e.clientX : e.clientY + scrollY, first, total, sign: !i && stage.dataset.layout === 'right' ? -1 : 1, height: stage.clientHeight};
    });
    bar.addEventListener('pointermove', e => {
      if (!from) return;
      const moved = (upright() ? e.clientX : e.clientY + scrollY) - from.at;
      if (!moved) return;
      if (i === 2) setHeight(from.height + moved); else setShare(i, (from.first + from.sign * moved) / from.total);
    });
    for (const end of ['pointerup', 'pointercancel']) bar.addEventListener(end, () => { from = null; bar.classList.remove('on'); stage.classList.remove('resizing'); dirty = true; });
    bar.addEventListener('dblclick', () => {
      if (i === 2) delete heights[room()];
      else { const next = [...share()]; next[i] = SHARE[arrangement()][i]; shares[arrangement()] = next; if (next.every((v, k) => v === SHARE[arrangement()][k])) delete shares[arrangement()]; }
      arrange();
    });
    bar.addEventListener('keydown', e => {
      const d = {ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1}[e.key];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      if (i === 2) setHeight(stage.clientHeight + 20 * d); else setShare(i, share()[i] + 0.02 * d * (!i && stage.dataset.layout === 'right' ? -1 : 1));
    });
  });

  // The name of a view: click to make it the large one, drag onto another view to swap the two.
  for (const v of stage.querySelectorAll('.view')) {
    const b = v.querySelector('.name'), name = v.dataset.view;
    let from = null, target = null, dragged = false;
    const aim = next => { if (next === target) return; target?.classList.remove('target'); target = next; target?.classList.add('target'); };
    b.addEventListener('pointerdown', e => { if (!e.button) { from = {x: e.clientX, y: e.clientY}; dragged = false; b.setPointerCapture(e.pointerId); } });
    b.addEventListener('pointermove', e => {
      if (!from || (!dragged && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6)) return;
      dragged = true; v.classList.add('moving');
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.view');
      aim(over && over !== v ? over : null);
    });
    const drop = e => {
      const onto = e.type === 'pointerup' && target?.dataset.view;
      from = null; v.classList.remove('moving'); aim(null);
      if (onto) swap(name, onto);
    };
    b.addEventListener('pointerup', drop); b.addEventListener('pointercancel', drop);
    b.addEventListener('click', () => { if (!dragged && slots.m !== name) swap(name, slots.m); dragged = false; });
  }
  const resized = new ResizeObserver(() => { dirty = true; });
  for (const name of VIEWS) resized.observe($(name));

  function zoomMap(factor) {
    mapView.radiusNm = clamp((mapView.radiusNm ?? radius) * factor, 0.5, 90);
    $('recentre').hidden = false; dirty = true;
  }
  $('zoom-in').onclick = () => zoomMap(1 / 1.5);
  $('zoom-out').onclick = () => zoomMap(1.5);
  $('recentre').onclick = () => { mapView = {radiusNm: null, lat: null, lon: null}; $('recentre').hidden = true; dirty = true; };
  function panMap(dx, dy) {
    const c = $('map'), p = sim.unproject(c.clientWidth / 2 - dx, c.clientHeight / 2 - dy);
    mapView.lat = p.lat; mapView.lon = p.lon; mapView.radiusNm ??= radius;
    $('recentre').hidden = false; dirty = true;
  }
  // Drag to pan the map or look around, pinch to zoom, wheel to zoom, double-click to reset.
  for (const name of ['map', 'cockpit', 'chase']) {
    const c = $(name), fingers = new Map();
    let moved = 0, spread = 0;
    const zoom = f => {
      if (name === 'map') zoomMap(1 / f);
      else look[name].zoom = clamp(look[name].zoom * f, name === 'chase' ? 0.35 : 1, 4);
      dirty = true;
    };
    const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.addEventListener('pointerdown', e => {
      if (!sim || e.button) return;
      c.setPointerCapture(e.pointerId); fingers.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (fingers.size === 1) moved = 0; else spread = gap();
    });
    c.addEventListener('pointermove', e => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const dx = e.clientX - f.x, dy = e.clientY - f.y;
      f.x = e.clientX; f.y = e.clientY; moved += Math.hypot(dx, dy);
      if (fingers.size === 2) { const g = gap(); if (spread > 10) zoom(g / spread); spread = g; return; }
      if (moved < 5) return;
      if (name === 'map') panMap(dx, dy);
      else {
        const v = look[name], s = (name === 'chase' ? 0.4 : 0.12) / (name === 'chase' ? 1 : v.zoom);
        v.yaw = ((v.yaw - dx * s + 540) % 360) - 180;
        v.pitch = clamp(v.pitch + dy * s * (name === 'chase' ? -1 : 1), -55, 40);
      }
      dirty = true;
    });
    const up = e => {
      const tap = fingers.delete(e.pointerId) && !fingers.size && moved < 5 && e.type === 'pointerup';
      if (tap && name === 'map') {
        const box = c.getBoundingClientRect();
        const hit = sim.pick(e.clientX - box.left, e.clientY - box.top, e.pointerType === 'touch' ? 24 : 14);
        if (hit && hit !== id) choose(hit);
      }
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', e => {
      if (!sim) return;
      e.preventDefault(); zoom(Math.exp(-clamp(e.deltaY, -120, 120) * 0.002));
    }, {passive: false});
    c.addEventListener('dblclick', () => {
      if (name === 'map') $('recentre').click(); else Object.assign(look[name], {yaw: 0, pitch: 0, zoom: 1});
      dirty = true;
    });
  }

  // ---- readouts ----
  const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
  const scores = AHEAD.map(m => {
    const li = document.createElement('li');
    li.append(`in ${m} min`, document.createElement('b'), document.createElement('small'));
    $('scores').append(li);
    return li;
  });
  function readout(s) {
    text($('callsign'), s.callsign);
    const route = s.from || s.to ? `${s.from || '?'} → ${s.to || '?'}` : '';
    text($('route'), [route, s.aircraft].filter(Boolean).join(' · '));
    text($('altitude'), s.ground ? 'on ground' : Number.isFinite(s.altitude) ? `${(Math.round(s.altitude / 25) * 25).toLocaleString('en-US')} ft` : '–');
    text($('speed'), Number.isFinite(s.speed) ? `${Math.round(s.speed)} kt` : '–');
    const fpm = Number.isFinite(s.verticalRate) ? Math.round(s.verticalRate / 50) * 50 : null;
    text($('climb'), fpm === null ? '–' : `${fpm > 0 ? '+' : fpm < 0 ? '−' : ''}${Math.abs(fpm).toLocaleString('en-US')} fpm`);
    AHEAD.forEach((m, i) => {
      const o = s.outcomes.find(q => q.minutes === m), li = scores[i], known = o && o.nm !== null, right = known && o.nm <= RIGHT_NM;
      li.className = known ? (right ? 'hit' : 'miss') : '';
      text(li.children[0], known ? `${right ? '✓' : '✕'} ${o.nm.toFixed(1)} nm` : '–');
      const before = s.older?.find(q => q.minutes === m), checked = before && before.nm !== null;
      text(li.children[1], checked ? `${before.nm <= RIGHT_NM ? '✓' : '✕'} ${before.nm.toFixed(1)} nm` : '–');
      li.title = known ? `The position predicted for ${m} min ahead is ${o.nm.toFixed(1)} nm from the path the aircraft flew (${right ? 'right' : 'wrong'}), and ${o.timed.toFixed(1)} nm from where it was at that minute` : 'The recording does not show where the aircraft was at that time';
    });
  }

  // ---- playback ----
  function setPlaying(on) { playing = on; dirty = true; play.setAttribute('aria-label', on ? 'Pause' : 'Play'); last = performance.now(); }
  function seekTo(t) { time = clamp(t, 0, DURATION); lostFor = 0; dirty = true; }
  play.onclick = () => { if (!playing && time >= DURATION) seekTo(0); setPlaying(!playing); };
  $('back').onclick = () => seekTo(time - 30);
  $('forward').onclick = () => seekTo(time + 30);
  seek.oninput = () => seekTo(+seek.value);
  document.addEventListener('keydown', e => {
    if (!sim || e.altKey || e.ctrlKey || e.metaKey || e.target.closest('input,select')) return;
    if (e.key === ' ') { if (e.target.closest('button,a')) return; play.click(); }
    else if (e.key === 'ArrowLeft') seekTo(time - 30);
    else if (e.key === 'ArrowRight') seekTo(time + 30);
    else if (e.key === '+' || e.key === '=') zoomMap(1 / 1.5);
    else if (e.key === '-') zoomMap(1.5);
    else return;
    e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => { last = performance.now(); });

  // The large view is painted every time; while playing, the two small ones take turns.
  let turn = 0;
  function paint() {
    const small = visible().slice(1), skip = playing && small.length > 1 ? small[turn++ % 2] : '';
    const canvas = name => name === skip || hidden.includes(name) ? null : $(name);
    const s = sim.render({time, id, minutes: ahead, within: RIGHT_NM, playing, compare, map: canvas('map'), cockpit: canvas('cockpit'), chase: canvas('chase'), mapView, look});
    if (!s) { choose(SCENES[0].id, SCENES[0].at); return; }
    radius = s.radiusNm;
    readout(s);
    text($('clock'), clock(time));
    seek.value = String(time);
    seek.setAttribute('aria-valuetext', clock(time));
    listFlights();
    document.body.dataset.painted = String(time);
    return s;
  }
  let nextScene = SCENES.indexOf(wanted), painted = 0, cost = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const step = Math.min(0.25, Math.max(0, now - last) / 1000);
    if (playing) {
      time += step * rate; dirty = true;
      if (time >= DURATION) { time = DURATION; setPlaying(false); }
    }
    last = now;
    if (scenery !== sim.scenery) { scenery = sim.scenery; dirty = true; }
    // While a bar is dragged the last picture is scaled to fit, and repainted only as often as leaves the drag smooth.
    if (!dirty || (stage.classList.contains('resizing') && now - painted < 5 * cost)) return;
    dirty = false;
    const began = performance.now(), s = paint();
    painted = performance.now(); cost = painted - began;
    // Five seconds after the flight has landed or left the recording, go on to the next one.
    if (playing && s) {
      lostFor = s.ground || s.waiting || !s.forecast ? lostFor + step : 0;
      if (lostFor > 5) {
        const at = SCENES.findIndex(q => q.id === id);
        nextScene = ((at >= 0 ? at : nextScene) + 1) % SCENES.length;
        choose(SCENES[nextScene].id, SCENES[nextScene].at);
      }
    }
  }
  const engine = $('engine');
  const slow = setTimeout(() => { if (!sim) text($('loading'), 'Still loading. If nothing appears, reload the page.'); }, 60000);
  window.addEventListener('skywatch-sim-ready', () => {
    if (sim) return;
    clearTimeout(slow);
    sim = engine.contentWindow.skywatchSim;
    for (const c of [flight, seek, play, $('back'), $('forward'), $('compare')]) c.disabled = false;
    if (query.get('compare') === '1') setCompare(true);
    paint();
    $('loading').hidden = true;
    stage.setAttribute('aria-busy', 'false');
    window.skywatch = {get time() { return time; }, get flight() { return id; }, seek: seekTo};
    setPlaying(query.get('play') !== '0' && !matchMedia('(prefers-reduced-motion: reduce)').matches);
    requestAnimationFrame(frame);
  });
  engine.src = 'engine.html';
})();
