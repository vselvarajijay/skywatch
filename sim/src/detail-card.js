// Use observed values from the current continuous segment for the profile.
const detailNumber = new Intl.NumberFormat('en-US', {maximumFractionDigits:0});
const profileNumber = new Intl.NumberFormat('en-US', {maximumFractionDigits:2});
const historySeconds = 300;
let detailRenderKey = null;

const profilePlot = document.createElement('div');
profilePlot.className = 'at-history';
profilePlot.innerHTML = `
  <div class="at-history-grid">
    <div class="at-plot"><i class="at-last-report" hidden></i></div>
    <div class="at-y-axis" aria-hidden="true"><span></span><span></span><span></span></div>
    <div class="at-x-axis" aria-hidden="true"><span>−5 min</span><span>−2:30</span><span>Now</span></div>
  </div>
  <p class="at-no-history" hidden></p>`;
const profileSvg = $('profile');
const profileLine = $('profile-line');
profileSvg.before(profilePlot);
const plot = profilePlot.querySelector('.at-plot');
plot.prepend(profileSvg);
profileSvg.setAttribute('viewBox','0 0 100 100');
profileLine.setAttribute('vector-effect','non-scaling-stroke');
profileLine.insertAdjacentHTML('beforebegin',
  '<path class="at-grid-lines" d="M0 0H100 M0 50H100 M0 100H100" vector-effect="non-scaling-stroke"/>'+
  '<path class="at-grid-ticks" d="M0 0V100 M50 0V100 M100 0V100" vector-effect="non-scaling-stroke"/>'+
  '<path class="at-plot-fill"/>');
const profileGrid = profilePlot.querySelector('.at-history-grid');
const profileEmpty = profilePlot.querySelector('.at-no-history');
const profileFill = profileSvg.querySelector('.at-plot-fill');
const profileAxis = profilePlot.querySelectorAll('.at-y-axis span');
const profileMarker = profilePlot.querySelector('.at-last-report');
const profileTitle = document.createElementNS('http://www.w3.org/2000/svg','title');
profileSvg.prepend(profileTitle);

function detailHistory(point,elapsed) {
  const {segment,i:lastIndex} = point;
  const ground = Boolean(segment.kind), column = ground ? 4 : 3;
  const start = elapsed-historySeconds;
  const points = segment.points;
  let first = lastIndex;
  while (first>0 && points[first-1][0]>=start) first--;
  const runs = [];
  let run = null, min = Infinity, max = -Infinity;
  for (let i=first;i<=lastIndex;i++) {
    const at = points[i][0], value = points[i][column];
    if (at<start || at>elapsed) continue;
    if (!Number.isFinite(value)) {
      run = null;
      continue;
    }
    if (!run) {
      run = [];
      runs.push(run);
    }
    run.push([at,value]);
    min = Math.min(min,value);
    max = Math.max(max,value);
  }
  let verticalRate = null;
  if (!ground && run?.length>=2) {
    const [at,value] = run.at(-1);
    const anchor = run.find(([sec])=>sec>=elapsed-60 && at-sec>=15);
    if (anchor) verticalRate = 60*(value-anchor[1])/(at-anchor[0]);
  }
  return {runs,min,max,verticalRate,lastReport:run?.at(-1)};
}

function profileDomain(min,max,ground) {
  const interval = Math.max((max-min)/2,ground ? .5 : 100);
  const magnitude = 10**Math.floor(Math.log10(interval));
  const step = [1,2,5,10].find(n=>n*magnitude>=interval)*magnitude;
  let low = Math.floor(min/step)*step, high = Math.ceil(max/step)*step;
  if (low===high) {
    low -= step;
    high += step;
  }
  if (ground) low = Math.max(0,low);
  return [low,high];
}

function drawProfile(history,ground,elapsed) {
  const {runs,min,max,lastReport} = history;
  const measure = ground ? 'Ground speed' : 'Altitude', unit = ground ? 'kt' : 'ft';
  $('profile-label').textContent = measure+' history · '+unit;
  $('profile-label').hidden = false;
  profilePlot.hidden = false;
  profileGrid.hidden = !runs.length;
  profileEmpty.hidden = Boolean(runs.length);
  profileSvg.toggleAttribute('hidden',!runs.length);
  if (!runs.length) {
    profileEmpty.textContent = 'No '+measure.toLowerCase()+' reports in the past 5 min.';
    return;
  }

  const [low,high] = profileDomain(min,max,ground);
  const x = at=>100*(1-(elapsed-at)/historySeconds);
  const y = value=>100*(high-value)/(high-low);
  const coordinate = ([at,value])=>x(at).toFixed(2)+' '+y(value).toFixed(2);
  const lines = [], areas = [];
  for (const run of runs) {
    const path = 'M'+run.map(coordinate).join(' L');
    // A round, zero-length stroke marks an isolated observation.
    lines.push(run.length===1 ? path+' l0 0' : path);
    if (run.length>1) {
      areas.push(path+' V100 H'+x(run[0][0]).toFixed(2)+' Z');
    }
  }
  profileLine.setAttribute('d',lines.join(' '));
  profileFill.setAttribute('d',areas.join(' '));
  [high,(high+low)/2,low].forEach((value,i)=>profileAxis[i].textContent=profileNumber.format(value));
  profileMarker.hidden = !lastReport;
  if (lastReport) {
    profileMarker.style.left = x(lastReport[0])+'%';
    profileMarker.style.top = y(lastReport[1])+'%';
  }
  const label = measure+' observations during the past five minutes. Range '+profileNumber.format(min)+' to '+
    profileNumber.format(max)+' '+unit+'.'+(lastReport ? ' Latest report '+profileNumber.format(lastReport[1])+' '+unit+
      ', '+Math.round(elapsed-lastReport[0])+' seconds before replay time.' : '');
  profileSvg.setAttribute('aria-label',label);
  profileTitle.textContent = label;
}

function updateDetail(point,regionalPositions) {
  const sec = Math.floor(time);
  const key = !selected ? 'closed' : point ? selected+'|'+sec+'|'+(point.segment.kind||'air')+'|'+point.segment.start+'|'+point.status : selected+'|missing';
  if (key===detailRenderKey) return;
  detailRenderKey=key;
  const card=$('selected');
  if (card.dataset.track !== selected) card.parentElement.scrollTop = 0;
  card.hidden=!selected;
  $('ual916-promo').hidden=!(denseActive && selected==='aa6b7e' && point && identity(point).label==='UAL916');
  const history=selected && point ? detailHistory(point,time) : null;
  updateFlightDetails(selected ? point : null,regionalPositions,history);
  if (!selected) { card.dataset.track=''; return; }

  const kind=$('detail-kind'), id=$('detail-id'), name=$('detail-name'),
    speed=$('detail-speed'), valueLabel=$('detail-value-label'), value=$('detail-value'),
    trend=$('trend');
  card.dataset.fix = point ? 'present' : 'missing';
  if (!point) {
    kind.textContent='Selected track'; if(card.dataset.track!==selected)id.textContent=selected.toUpperCase();
    card.dataset.track=selected;
    name.textContent='No position report at this replay time.';
    speed.textContent='—'; valueLabel.textContent='Altitude'; value.textContent='—';
    trend.textContent=''; profilePlot.hidden=true; $('profile-label').hidden=true;
    return;
  }
  const s=point.segment, ident=identity(point), ground=Boolean(s.kind);
  const profile=!ground || s.kind==='aircraft' ? getAircraftProfile(s,time) : null;
  const typeName=profile?.aircraftClass && profile.known ? profile.name : (s.kind==='vehicle'?'':s.type);
  card.dataset.track=selected;card.dataset.kind=s.kind || 'airborne';
  kind.textContent=trafficKind(s,profile);
  id.textContent=ident.label;
  name.textContent=[ident.operator || (profile?'Operator unidentified':''),typeName,s.reg!==ident.label?s.reg:''].filter(Boolean).join(' · ');
  const speedKnown=Number.isFinite(point.speed);
  speed.textContent=speedKnown ? (ground ? point.speed.toLocaleString('en-US',{maximumFractionDigits:1}) : detailNumber.format(point.speed))+' kt' : 'Unreported';
  valueLabel.textContent=ground?'Direction':localTraffic?'Est. altitude':'Altitude';
  value.textContent=ground
    ? (Number.isFinite(point.bearing) ? (Math.round(point.bearing)%360+360)%360+'° true' : 'Unreported')
    : (Number.isFinite(point.alt) ? detailNumber.format(point.alt)+' ft' : 'Unreported');

  const rate = history.verticalRate;
  if(point.statusNote){
    trend.textContent=point.statusNote;
  }else if (ground) {
    trend.textContent=speedKnown ? (point.speed===0 ? 'Stationary' : point.speed<=1 ? 'At or below 1 kt' : 'Moving on surface') : 'Surface report';
  } else if (rate===null) {
    trend.textContent='Vertical trend unavailable';
  } else if (Math.abs(rate)<150) {
    trend.textContent='Near level';
  } else {
    trend.textContent=(rate>0?'Climbing':'Descending')+' · ~'+detailNumber.format(Math.round(Math.abs(rate)/50)*50)+' ft/min';
  }
  drawProfile(history,ground,time);
}
$('close').addEventListener('click',()=>{
  selected='';
  lastUiTime=-1;
  draw();
  save();
});
