(() => {
  const get = id => document.getElementById(id);
  const flight = promoFlight;
  const query = new URLSearchParams(location.search);
  const map = get('map-feed'), cockpit = get('cockpit-feed'), chase = get('chase-feed');
  const mapMode = get('map-mode');
  mapMode.value = query.get('map') === 'surface' ? 'surface' : 'follow';
  const updateMapCaption = () => { get('map-caption').textContent = mapMode.value === 'surface' ? 'SFO surface' : 'Following UAL916'; };
  updateMapCaption();
  const seek = get('seek'), play = get('play'), rate = get('rate');
  const clipLength = flight.end - flight.start;
  const bound = value => Math.max(flight.start, Math.min(flight.end, value));
  const paramsTime = query.has('t') ? Number(query.get('t')) : flight.start;
  let time = bound(Number.isFinite(paramsTime) ? paramsTime : flight.start);
  let engine = null, running = false, animation = 0, resizeFrame = 0;
  let anchorTime = time, anchorWall = 0, lastPaint = -Infinity, hideTimer = 0;
  const number = new Intl.NumberFormat('en-US', {maximumFractionDigits:0});
  const formatted = value => Number.isFinite(value) ? number.format(Math.round(value) || 0) : '—';
  const displayClock = value => {
    const t = Math.floor(value) + 7 * 3600;
    return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60]
      .map(part => String(part).padStart(2, '0')).join(':');
  };
  const phase = at => (flight.keyframes.findLast(key => key.time <= at) || flight.keyframes[0]).label;
  const replayURL = new URL('openflightpath.html', location.href);
  replayURL.search = new URLSearchParams({
    promo:'1', recording:'fog', severity:'dense', airport:'SFO', view:'airport',
    dimension:'2', track:flight.trackId, follow:'1', t:String(time), speed:'1'
  });

  if (['1','2','5','10'].includes(query.get('speed'))) rate.value = query.get('speed');
  seek.min = flight.start;
  seek.max = flight.end;
  const x = at => (at - flight.start) / clipLength;
  const ceiling = Math.ceil(Math.max(...flight.profile.map(point => point[1])) / 500) * 500;
  const plot = flight.profile.map(([at, altitude], index) =>
    (index ? 'L' : 'M') + (1000 * x(at)).toFixed(2) + ' ' + (30 - 28 * altitude / ceiling).toFixed(2)).join(' ');
  get('alt-line').setAttribute('d', plot);
  get('alt-area').setAttribute('d', plot + ' L1010 32 L-25 32 Z');
  for (const event of flight.keyframes) {
    const cue = document.createElement('button');
    cue.type = 'button';
    cue.textContent = event.label;
    cue.title = 'Jump to ' + event.label.toLowerCase() + ' at ' + displayClock(event.time) + ' AM PST';
    cue.style.left = (100 * x(event.time)) + '%';
    cue.onclick = () => setTime(event.time);
    get('marks').append(cue);
  }

  function readout() {
    const stamp = displayClock(time);
    get('clock').textContent = stamp;
    get('clock').dateTime = '2024-12-18T' + stamp + '-08:00';
    get('phase').textContent = phase(time);
    seek.value = time;
    seek.setAttribute('aria-valuetext', stamp + ' AM Pacific, ' + phase(time));
    document.documentElement.style.setProperty('--progress', (100 * x(time)) + '%');
  }
  function stop() {
    running = false;
    cancelAnimationFrame(animation);
    play.setAttribute('aria-pressed', 'false');
    play.setAttribute('aria-label', time >= flight.end ? 'Replay all views' : 'Play all views');
  }
  function fail() {
    stop();
    engine = null;
    document.body.dataset.ready = 'false';
    get('views').setAttribute('aria-busy', 'false');
    for (const control of [play, seek, get('restart')]) control.disabled = true;
    const retry = document.createElement('a');
    retry.href = location.href;
    retry.textContent = 'Reload the page';
    get('loading').firstElementChild.replaceChildren('The flight cameras could not load.', retry);
    get('loading').hidden = false;
  }
  function render() {
    if (!engine) return;
    try {
      const fix = engine.render({time, cockpit, chase, mapMode:mapMode.value});
      if (fix.callsign !== flight.callsign || fix.waiting) throw new Error('Expected UAL916 position within the edited clip');
      get('altitude').textContent = formatted(fix.altitude);
      get('ground-speed').textContent = formatted(fix.speed);
      get('track').textContent = Number.isFinite(fix.track) ? String(Math.round(fix.track) % 360).padStart(3, '0') : '—';
      if (Number.isFinite(fix.vehicleCount)) {
        for (const [id,count] of [['air-count',fix.airborneCount],['ground-count',fix.surfaceAircraftCount],['vehicle-count',fix.vehicleCount]]) {
          const text = String(count);
          if (get(id).textContent !== text) get(id).textContent = text;
        }
        get('map-counts').hidden = false;
      }
      readout();
    } catch (error) {
      console.error('UAL916 camera render failed', error);
      fail();
    }
  }
  function tick(now) {
    if (!running) return;
    if (now - lastPaint >= 1000 / 30 - 1) {
      lastPaint = now;
      time = Math.min(flight.end, anchorTime + (now - anchorWall) * Number(rate.value) / 1000);
      render();
      if (time === flight.end || !running) { stop(); return; }
    }
    animation = requestAnimationFrame(tick);
  }
  function start() {
    if (!engine || running) return;
    if (time >= flight.end) { time = flight.start; render(); }
    running = true;
    anchorTime = time; anchorWall = performance.now(); lastPaint = -Infinity;
    play.setAttribute('aria-pressed', 'true'); play.setAttribute('aria-label', 'Pause all views');
    animation = requestAnimationFrame(tick);
  }
  function setTime(at) {
    if (!engine) return;
    stop();
    time = bound(at);
    render();
  }
  play.onclick = () => running ? stop() : start();
  get('restart').onclick = () => setTime(flight.start);
  seek.addEventListener('input', () => setTime(Number(seek.value)));
  rate.onchange = () => { anchorTime = time; anchorWall = performance.now(); };
  mapMode.onchange = () => { updateMapCaption(); render(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

  function scheduleResize() {
    if (resizeFrame || !engine) return;
    resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; render(); });
  }
  const panes = Array.from(document.querySelectorAll('[data-camera]'));
  function feature(name) {
    if (!panes.some(p => p.dataset.camera === name)) name = 'chase';
    // Move grid areas while keeping the live map iframe mounted and selected.
    const order = [name, ...['map','cockpit','chase'].filter(key => key !== name)];
    for (const pane of panes) {
      const position = order.indexOf(pane.dataset.camera);
      pane.style.gridArea = ['primary','upper','lower'][position];
      pane.querySelector('button').setAttribute('aria-pressed', String(position === 0));
    }
    scheduleResize();
  }
  for (const button of document.querySelectorAll('[data-feature]')) {
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 12.5v4h4M16.5 7.5v-4h-4M16 4 10.5 9.5"/></svg>';
    button.onclick = () => feature(button.dataset.feature);
  }
  feature(query.get('feature'));

  function wake() {
    if (document.body.dataset.presenting !== 'true') return;
    document.body.dataset.awake = 'true';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { delete document.body.dataset.awake; }, 1300);
  }
  function present(value) {
    document.body.dataset.presenting = String(value);
    get('present').setAttribute('aria-pressed', String(value));
    get('restore').hidden = !value;
    if (value) { get('present').blur(); wake(); }
    else { clearTimeout(hideTimer); delete document.body.dataset.awake; get('present').focus({preventScroll:true}); }
    scheduleResize();
  }
  get('present').onclick = () => present(true);
  get('restore').onclick = () => present(false);
  get('views').addEventListener('click', event => {
    if (document.body.dataset.presenting === 'true' && event.target.closest('.feed')) running ? stop() : start();
  });
  for (const name of ['pointermove','pointerdown','focusin']) document.addEventListener(name, wake, {passive:true});
  const screen = get('fullscreen');
  screen.disabled = !document.fullscreenEnabled;
  async function toggleFullscreen() {
    if (screen.disabled) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (error) { console.info('Full screen unavailable', error); }
  }
  screen.onclick = toggleFullscreen;
  document.addEventListener('fullscreenchange', () => {
    const full = Boolean(document.fullscreenElement);
    screen.setAttribute('aria-pressed', String(full));
    screen.setAttribute('aria-label', full ? 'Exit full screen' : 'Enter full screen');
    scheduleResize();
  });
  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    const clean = document.body.dataset.presenting === 'true';
    if (clean && event.key === 'Escape') { present(false); return; }
    if (event.target.closest('input,select,textarea')) return;
    switch (event.key.toLowerCase()) {
      case ' ': if (event.target.closest('button')) return; running ? stop() : start(); break;
      case 'h': present(!clean); break;
      case 'f': toggleFullscreen(); break;
      case 'home': setTime(flight.start); break;
      case 'arrowleft': setTime(time - 5); break;
      case 'arrowright': setTime(time + 5); break;
      default: return;
    }
    event.preventDefault();
  });
  new ResizeObserver(scheduleResize).observe(get('views'));
  new ResizeObserver(scheduleResize).observe(cockpit);
  let startupTimer;
  function ready() {
    const camera = map.contentWindow?.flightpathPromo;
    if (engine || !camera) return;
    clearTimeout(startupTimer);
    engine = camera;
    render();
    if (!engine) return;
    get('loading').hidden = true;
    get('views').setAttribute('aria-busy', 'false');
    for (const control of [play, seek, get('restart')]) control.disabled = false;
    document.body.dataset.ready = 'true';
    if (query.get('clean') === '1') present(true);
    if (query.get('play') === '1' && !matchMedia('(prefers-reduced-motion: reduce)').matches) start();
  }
  window.addEventListener('flightpath-promo-ready', ready);
  map.addEventListener('load', ready);
  map.addEventListener('error', fail);
  startupTimer = setTimeout(() => { if (!engine) fail(); }, 45000);
  readout();
  map.src = replayURL.href;
})();
