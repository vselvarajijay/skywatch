const routeEnds=['from','to'].map(side=>{
  const node=$('route-'+side);
  return {node, code:node.querySelector('strong'), place:node.querySelector('.flight-place'), evidence:node.querySelector('.flight-evidence')};
});
const flightEvidenceTime=new Intl.DateTimeFormat('en-US',{
  timeZone:localTimeZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'
});
const routeEpoch=Date.parse(data.flightRoutes.epoch);
let previousRouteKey='';
function drawRoute(route){
  const key=JSON.stringify([route.from,route.to]);
  if(key===previousRouteKey)return;
  previousRouteKey=key;
  [route.from,route.to].forEach((endpoint,index)=>{
    const el=routeEnds[index];
    el.node.dataset.available=String(Boolean(endpoint));
    el.code.textContent=endpoint?.code || '—';
    el.place.textContent=endpoint?.name || 'Unknown airport';
    el.evidence.textContent=endpoint?.source || '';
    el.evidence.title=Number.isFinite(endpoint?.time) ? flightEvidenceTime.format(routeEpoch+endpoint.time*1000) : '';
  });
}
function updateFlightDetails(point,regionalPositions,history){
  const aircraft=Boolean(point && (!point.segment.kind || point.segment.kind==='aircraft'));
  $('flight-route').hidden=!aircraft;
  $('flight-summary').hidden=!aircraft;
  $('telemetry-head').hidden=!aircraft;
  $('flight-heading').hidden=!aircraft || Boolean(point.segment.kind);
  $('flight-fix').hidden=!aircraft;
  const operator=aircraft && flightOperatorAt(point.segment,time);
  $('operator-activity').hidden=!operator;
  if(!aircraft)return;
  const route=flightRouteAt(point,time);
  drawRoute(route);
  const ident=identity(point);
  const aircraftClass=getAircraftProfile(point.segment,time).aircraftClass;
  $('summary-id').textContent=ident.label;
  $('summary-operator').textContent=[operator?.name,aircraftClass].filter(Boolean).join(' · ') || point.segment.type || 'Aircraft';
  $('summary-route').textContent=route.from || route.to ? (route.from?.code || '—')+' → '+(route.to?.code || '—') : 'Route unknown';
  $('flight-summary').setAttribute('aria-label','View flight details for '+[ident.label,aircraftClass].filter(Boolean).join(', '));
  if(operator){
    const counts=operatorTrafficAt(operator.code,time,regionalPositions);
    $('operator-title').textContent=operator.name+' activity';
    $('operator-air').textContent=counts.airborne;
    $('operator-ground').textContent=counts.ground;
    $('operator-departures').textContent=counts.departures;
    $('operator-arrivals').textContent=counts.arrivals;
    $('departure-unit').textContent=counts.departures===1?'departure':'departures';
    $('arrival-unit').textContent=counts.arrivals===1?'arrival':'arrivals';
    $('operator-activity').setAttribute('aria-label',operator.name+' activity in '+(iadActive?'the Dulles area':'the Bay Area')+' at the replay time');
  }
  const fields=flightTelemetryAt(point,time,history);
  $('detail-clock').textContent=clock(time)+' '+meridiem(time);
  $('detail-heading').textContent=fields.heading==null?'Unreported':(Math.round(fields.heading)%360+360)%360+'° true';
  $('detail-fix').textContent=fields.lastReportAge==null?'Unreported':fields.lastReportAge<1?'Just now':Math.floor(fields.lastReportAge)+' s ago';
}
$('flight-summary').addEventListener('click',()=>{
  const card=$('selected');
  card.focus({preventScroll:true});
  card.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
});
