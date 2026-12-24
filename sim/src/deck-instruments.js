// The inspector and map use the same recorded airport surface layouts.
let displayedAirport = '';
function updateAirfield(field) {
  if (displayedAirport === field.id) return;
  displayedAirport = field.id;
  $('tower-view').hidden=field.id!=='SFO';
  $('field-id').textContent = field.id;
  $('field-name').textContent = field.name;
  const coordinate = (value, positive, negative) =>
    Math.abs(value).toFixed(3) + '°' + (value < 0 ? negative : positive);
  $('field-position').textContent = coordinate(field.lat, 'N', 'S') + '  ' + coordinate(field.lon, 'E', 'W');

  const lines = (field.runways || []).filter(runway => runway.length >= 2);
  const layout = layouts.airports[field.id];
  const diagram = $('field-diagram');
  const bounds = lines.flat();
  if (layout?.bbox) {
    const [west,south,east,north] = layout.bbox;
    bounds.push([west,south], [east,north]);
  }
  diagram.toggleAttribute('hidden', !bounds.length);
  if (!bounds.length) return;
  const eastScale = Math.cos(field.lat * radians);
  const longitudes = bounds.map(point => point[0]), latitudes = bounds.map(point => point[1]);
  const west = Math.min(...longitudes), east = Math.max(...longitudes);
  const south = Math.min(...latitudes), north = Math.max(...latitudes);
  const scale = Math.min(131/Math.max(1e-8,(east-west)*eastScale), 84/Math.max(1e-8,north-south));
  const centerLon = (west+east)/2, centerLat = (south+north)/2;
  function linePath(line) {
    return line.map(([lon,lat],i) => (i ? 'L' : 'M') +
      (71+(lon-centerLon)*eastScale*scale).toFixed(1)+' '+(50+(centerLat-lat)*scale).toFixed(1)).join('');
  }
  const paths = {apron:[], taxiway:[], 'taxiway-line':[], buildings:[], pavement:[], runways:lines.map(linePath)};
  const polygonGroups = {apron:'apron', taxiway:'taxiway', terminal:'buildings', building:'buildings', runway:'pavement'};
  const lineGroups = {taxiway:'taxiway-line', runway:'runways'};
  for (const {kind,geometry} of layout?.features || []) {
    const polygon = geometry.type.endsWith('Polygon');
    const group = (polygon ? polygonGroups : lineGroups)[kind];
    if (!group) continue;
    const parts = geometry.type === 'MultiPolygon' ? geometry.coordinates.flat() :
      geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
    for (const part of parts) paths[group].push(linePath(part)+(polygon ? 'Z' : ''));
  }
  for (const [group,segments] of Object.entries(paths)) {
    $('field-'+group).setAttribute('d', segments.join(''));
  }
}

// Each bar represents the number of airborne tracks at a recorded minute.
function setupTimeline(activity) {
  const width = 900, height = 29, peak = Math.max(1,...activity);
  const step = width/(activity.length-1);
  const path = activity.map((n,i) => {
    const left = Math.max(0,i*step-step*.33);
    const right = Math.min(width,i*step+step*.33);
    const y = (height-height*n/peak).toFixed(2);
    return 'M'+left.toFixed(2)+' '+height+' V'+y+' H'+right.toFixed(2)+' V'+height+'Z';
  }).join(' ');
  $('activity-area').setAttribute('d',path);
  $('activity-line').setAttribute('d',path);
  const scrub = $('scrub'), input = $('time');
  const preview = document.createElement('div');
  preview.className = 'at-time-preview';
  preview.setAttribute('aria-hidden','true');
  preview.hidden = true;
  scrub.append(preview);
  const show = event => {
    const bounds = input.getBoundingClientRect();
    if (!bounds.width) return;
    const fraction = clamp((event.clientX-bounds.left)/bounds.width,0,1);
    const minute = Math.round(fraction*(activity.length-1));
    preview.textContent = clock(minute*60).slice(0,-3) + ' '+meridiem(minute*60)+' · ' + activity[minute] + ' tracks';
    preview.hidden = false;
    const half = preview.offsetWidth/2 + 2;
    preview.style.left = clamp(fraction*bounds.width,half,Math.max(half,bounds.width-half))+'px';
    scrub.style.setProperty('--preview-at',(fraction*100)+'%');
    scrub.classList.add('is-previewing');
  };
  const hide = () => {
    preview.hidden = true;
    scrub.classList.remove('is-previewing');
  };
  input.addEventListener('pointermove',show);
  input.addEventListener('pointerdown',show);
  input.addEventListener('pointerup',event => { if (event.pointerType !== 'mouse') hide(); });
  input.addEventListener('pointerleave',hide);
  input.addEventListener('pointercancel',hide);
  input.addEventListener('blur',hide);
}

const trafficStrip = document.createElement('div');
trafficStrip.className = 'at-traffic-strip';
trafficStrip.setAttribute('aria-hidden','true');
$('count').before(trafficStrip);
function updateTrafficStrip(values) {
  trafficStrip.replaceChildren(...values.filter(row => row[1]>0).map(([color,count]) => {
    const bar = document.createElement('i');
    bar.style.flexGrow = count;
    bar.style.background = color;
    return bar;
  }));
}

function drawSelectedLabel(point) {
  if (!point || !inView(point.x,point.y,0)) return;
  const { x, y } = point;
  const name = identity(point).label;
  const altText = Number.isFinite(point.alt) ? Math.round(point.alt).toLocaleString('en-US')+' ft' : 'Altitude unreported';
  const groundText = Number.isFinite(point.speed) ? point.speed.toLocaleString('en-US',{maximumFractionDigits:1})+' kt' : 'Speed unreported';
  const value = point.status==='lastSeen' ? point.statusNote : point.segment.kind ? groundText : altText;
  ctx.save();
  ctx.font = '600 11px ui-monospace,monospace';
  const width = Math.max(ctx.measureText(name).width,ctx.measureText(value).width)+17, height=34;
  const map = canvas.getBoundingClientRect();
  const blocked = [$('zoom'), $('orbit')].filter(el => !el.hidden).map(el => {
    const r = el.getBoundingClientRect();
    return [r.left-map.left-3,r.top-map.top-3,r.right-map.left+3,r.bottom-map.top+3];
  });
  if(towerLabelBox)blocked.push(towerLabelBox);
  blocked.push([0,H-39,130,H]);
  const offset=Math.max(22,(point.modelHit?.size??0)*.43+7);
  const placements = [
    [x+offset,y-height-13], [x-width-offset,y-height-13],
    [x+offset,y+11], [x-width-offset,y+11],
    [x-width/2,y-height-offset], [x-width/2,y+offset]
  ];
  const place = placements.find(([l,t]) =>
    l>=3 && t>=3 && l+width<=W-3 && t+height<=H-3 &&
    !blocked.some(([x0,y0,x1,y1]) => l<x1 && l+width>x0 && t<y1 && t+height>y0)
  );
  if (!place) { ctx.restore(); return; }
  const [left,top] = place;
  registerTrafficLabel([left,top,left+width,top+height],point);
  const attachX = clamp(x,left,left+width), attachY = clamp(y,top+3,top+height-3);
  const angle = Math.atan2(attachY-y,attachX-x);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#8cf0c49c';
  ctx.beginPath(); ctx.moveTo(x+9*Math.cos(angle),y+9*Math.sin(angle)); ctx.lineTo(attachX,attachY); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(left,top,width,height,4);
  ctx.fillStyle = '#0c1512f7'; ctx.fill(); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#caffdf'; ctx.fillText(name,left+8,top+10);
  ctx.font = '10px ui-monospace,monospace'; ctx.fillStyle = '#d2ddd5';
  ctx.fillText(value,left+8,top+24);
  ctx.restore();
}
