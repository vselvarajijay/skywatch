// Search holds the replay at its current instant while the flight or airport is chosen.
{
  const magnifier = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8.7" cy="8.7" r="5.6"/><path d="m13 13 4 4" stroke-linecap="round"/></svg>';
  const trigger = $('search-action').content.firstElementChild.cloneNode(true);
  trigger.id = 'bf-search-open';
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  trigger.innerHTML = magnifier + '<span>Find a flight or airport</span><kbd>' + shortcut + '</kbd>';
  trigger.title = 'Search airports and traffic (' + shortcut + ')';
  root.querySelector('.at-nav').prepend(trigger);

  const dialog = document.createElement('dialog');
  dialog.id = 'bf-search';
  dialog.setAttribute('aria-label', 'Search airports and traffic');
  dialog.innerHTML = '<div class="seek-input">' + magnifier +
    '<input id="bf-search-query" aria-label="Search by city, callsign, registration, airport or SFO gate" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="bf-search-list" placeholder="Search cities, airports, gates or traffic" autocomplete="off" spellcheck="false">' +
    '<button type="button" id="bf-search-close" aria-label="Close search">Esc</button></div>' +
    '<div class="seek-meta"><span id="bf-search-count" role="status"></span><time id="bf-search-at"></time></div>' +
    '<div id="bf-search-list" role="listbox" aria-label="Search results"></div>' +
    '<div class="seek-empty" id="bf-search-empty" hidden>No matches at this replay time.</div>' +
    '<footer class="seek-footer"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>↵</kbd> Select</span></footer>';
  root.append(dialog);
  const input = $('search-query'), list = $('search-list');
  const clean = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  let entries = [], results = [], cursor = -1, resume = false, previousFocus = null;

  let liveServiceKeys=new Set();
  function getEntries() {
    const points=trafficPositionsAt(time,false);
    const tracked=selectedFlightAt(time,points.get(selected));
    if(tracked)points.set(selected,tracked);
    liveServiceKeys=new Set([...points.values()].map(p=>p.segment.id+'|'+identity(p).label));
    const priorityAirports = [airport.id, 'SFO', 'OAK', 'SJC'];
    const visible = new Set(hit.filter(p => inView(p.x,p.y)).map(p => p.segment.id));
    const fields = [...airports.values()].map(field => {
      const position = priorityAirports.indexOf(field.id);
      return {field, title:field.id, detail:field.name, kind:'Airport',
        aliases:[field.icao, field.city, field.county],
        priority:position < 0 ? 5 : position};
    });
    const traffic = [...points.values()].map(point => {
      const s = point.segment, id = identity(point);
      const profile=!s.kind || s.kind==='aircraft' ? getAircraftProfile(s,time) : null;
      const kind = trafficKind(s,profile);
      const level = !s.kind && Number.isFinite(point.alt) ? Math.round(point.alt).toLocaleString('en-US') + ' ft' : '';
      const model = profile?.aircraftClass && profile.known ? profile.name : '';
      const detail = [id.operator, model, s.reg !== id.label ? s.reg : '', s.airportId || level].filter(Boolean).join(' · ');
      return {point, title:id.label, detail:detail || s.id.toUpperCase(), kind,
        aliases:[s.reg, s.type, s.id, s.airportId, id.operator, profile?.operatorCode, profile?.aircraftClass?'rotorcraft':'', model.replaceAll('-','')],
        priority:s.id === selected ? 0 : visible.has(s.id) ? 4 : 6};
    });
    const landmarks = iadActive?[]:[{place:data.sfoTower, placeType:'tower', title:'SFO control tower',
      detail:'Terminals 1 and 2 · 221 ft', kind:'Landmark', aliases:['ATC','tower','SFO airport'],priority:5}];
    for(const gate of iadActive?[]:data.sfoApron.gates) {
      landmarks.push({place:gate,placeType:'gate',title:'Gate '+gate.ref,detail:'San Francisco International',
        kind:'SFO gate',aliases:[gate.ref,'SFO','KSFO'],priority:8});
    }
    const cities=[...cityViews].map(([key,place])=>({place,cityKey:key,title:place.name,detail:place.area,kind:iadActive?'Airport landmark':place.group==='Bridges'?'Bridge':'City view',aliases:[key,place.airport],priority:5}));
    return [...fields, ...traffic, ...landmarks, ...cities].map(entry => ({
      ...entry, key:clean(entry.title),
      words:clean([entry.title, entry.detail, entry.kind, ...entry.aliases].join(' '))
    }));
  }

  function highlight(index, scroll) {
    if (cursor >= 0) list.children[cursor]?.setAttribute('aria-selected', 'false');
    cursor = index;
    const row = list.children[cursor];
    if (!row) { input.removeAttribute('aria-activedescendant'); return; }
    row.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', row.id);
    if (scroll) row.scrollIntoView({block:'nearest'});
  }

  function renderResults() {
    const query = clean(input.value), tokens = query.split(/\s+/).filter(Boolean);
    const rank = item => !query ? 0 : item.key === query ? 0 : item.key.startsWith(query) ? 1 : item.key.includes(query) ? 2 : 3;
    const history=query.length>=2 ? recordedFlightResults(query,liveServiceKeys,time) : [];
    results = entries.filter(item => tokens.every(token => item.words.includes(token))).concat(history)
      .sort((a,b) => rank(a)-rank(b) || a.priority-b.priority || a.title.localeCompare(b.title));
    const rows = document.createDocumentFragment();
    results.forEach((item, index) => {
      const row = document.createElement('div');
      row.id = 'bf-search-item-' + index;
      row.dataset.index = String(index);
      row.className = 'seek-result';
      row.setAttribute('role','option');
      row.setAttribute('aria-selected','false');
      row.dataset.kind = item.field || item.place ? 'airport' : item.point?.segment.kind || 'air';
      const text = document.createElement('div'), title = document.createElement('b'), detail = document.createElement('small');
      title.textContent = item.title; detail.textContent = item.detail;
      text.append(title, detail);
      const category = document.createElement('span');
      category.textContent = item.kind;
      row.append(text, category);
      rows.append(row);
    });
    list.replaceChildren(rows);
    list.scrollTop = 0;
    cursor = -1;
    highlight(results.length ? 0 : -1, false);
    $('search-count').textContent = results.length + (results.length === 1 ? ' result' : ' results');
    $('search-empty').hidden = results.length !== 0;
  }

  function nearestField(point) {
    let best = airport, minimum = Infinity;
    for (const field of geo.airports) {
      const dx = (field.lon-point.lon)*Math.cos(point.lat*radians), dy = field.lat-point.lat;
      const distance = dx*dx + dy*dy;
      if (distance < minimum) { best = field; minimum = distance; }
    }
    return best;
  }

  function locate(item) {
    if(item.field){flyToAirport(item.field);dialog.close();return;}
    cancelAirportFlight();
    if(item.cityKey){selectCity(item.cityKey);save();dialog.close();return;}
    if(item.place) {
      focusSFOFeature(item.place,item.placeType);save();dialog.close();return;
    }
    focusedGate='';
    if(item.recordedSegment)time=item.recordedAt;
    const point=item.recordedSegment ? aircraftAt(item.recordedSegment,time,false) : item.point;
    const transferFollow=Boolean(aircraftFollowId()) && canFollowAircraft(point);
    if(!transferFollow)stopAircraftFollow();
    selected = point ? point.segment.id : '';
    const alreadyVisible = point && hit.some(p => p.segment.id === selected && inView(p.x,p.y,24));
    if (!transferFollow && (!alreadyVisible || point?.segment.kind)) {
      airport = airports.get(point.segment.airportId) || nearestField(point);
      view = point.segment.kind ? 'surface' : 'airport';
      airportMenu.value = airport.id;
      $('extent').value = view;
      fitGround();
      if (point) {
        camera();
        panX += point.lon-centerX;
        panY += merc(point.lat)-centerY;
        if (is3D && !point.segment.kind) {
          // Fit high aircraft above the centered ground point even when viewing edge-on.
          const projection = make3DView(W,H,k,point.lon,merc(point.lat),pitch,yaw);
          const rise = projection.groundCenterY - projection.project(point.lon,point.lat,point.displayAlt)[1];
          if (rise > H*.36) zoom = Math.max(minZoom(), H*.36/rise);
        }
      }
    }
    selectTraffic(point);
    lastUiTime = -1;
    draw();
    save();
    dialog.close();
  }

  function openSearch() {
    if (dialog.open) return;
    previousFocus = document.activeElement;
    resume = playing;
    if (playing) setPlay(false);
    entries = getEntries();
    input.value = '';
    $('search-at').textContent = clock(time)+' '+meridiem(time)+' '+localZone;
    renderResults();
    dialog.showModal();
    input.setAttribute('aria-expanded','true');
    input.focus();
  }
  trigger.addEventListener('click',openSearch);
  document.addEventListener('keydown', event => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
    event.preventDefault();
    if (event.repeat) return;
    if (dialog.open) dialog.close(); else openSearch();
  });
  input.addEventListener('input',renderResults);
  input.addEventListener('keydown',event => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length) highlight(clamp(cursor + (event.key==='ArrowDown' ? 1 : -1),0,results.length-1),true);
    } else if (event.key === 'Enter' && results[cursor]) {
      event.preventDefault();
      locate(results[cursor]);
    }
  });
  list.addEventListener('click', event => {
    const row = event.target.closest('[data-index]');
    if (row) locate(results[Number(row.dataset.index)]);
  });
  $('search-close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom) dialog.close();
  });
  dialog.addEventListener('close',() => {
    if (dialog.open) return;
    input.setAttribute('aria-expanded','false');
    if (previousFocus && previousFocus !== document.body && previousFocus.isConnected) previousFocus.focus({preventScroll:true});
    else trigger.focus({preventScroll:true});
    if (resume && !document.hidden) setPlay(true);
    resume = false;
  });
}
