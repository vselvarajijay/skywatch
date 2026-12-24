// The transponder can operate several flights in one recording. Match the
// selected second and its broadcast identity before assigning either endpoint.
function flightRouteAt(point,seconds) {
  const segment=point?.segment;
  const empty={from:null,to:null};
  if(!segment || (segment.kind && segment.kind!=='aircraft') || !Number.isFinite(seconds))return empty;
  const t=point.status==='lastSeen' && Number.isFinite(point.lastReport)?point.lastReport:seconds;
  const ids=segment.callsigns || [];
  const i=bracket(ids,t);
  const call=i>=0 && ids[i] && ids[i][0]<=t?String(ids[i][1] || '').trim().toUpperCase():'';
  const ground=segment.kind==='aircraft';
  const database=data.flightRoutes;
  const legs=database?.legs[segment.id] || [];
  function unpackEndpoint(ref,outbound) {
    if(!ref)return null;
    const airport=database.airports[ref[0]];
    const source=ref[2]==='g'?(outbound?'Observed departure':'Observed arrival'):'Track estimate';
    return {code:airport[0],name:airport[1],source,time:ref[1]};
  }
  const candidates=legs.filter(leg=>{
    if(t<leg.start-.3 || t>leg.end+.3 || (call && leg.callsign && call!==leg.callsign))return false;
    if(!ground)return t>=leg.airStart-.3 && t<=leg.airEnd+.3;
    const ref=t<=leg.airStart+.3?leg.from:t>=leg.airEnd-.3?leg.to:null;
    return ref && ref[2]==='g' && database.airports[ref[0]][0]===segment.airportId;
  });
  const observed=candidates.length===1 ? candidates[0]:null;
  const from=unpackEndpoint(observed?.from,true),to=unpackEndpoint(observed?.to,false);
  if(from && to)return {from,to};
  const estimate=historicalAeroRoute(segment.id,call,t,ground?segment.airportId:null);
  if(!estimate)return {from,to};
  // A disagreed endpoint can indicate a missed stop or a different flight.
  // Never splice the remaining end of that trajectory onto the observed leg.
  if((from && estimate.from && from.code!==estimate.from.code) ||
     (to && estimate.to && to.code!==estimate.to.code))return {from,to};
  const endorsed=e=>e?{code:e.code,name:e.name,source:e.method,time:e.time}:null;
  return {from:from || endorsed(estimate.from),to:to || endorsed(estimate.to)};
}
