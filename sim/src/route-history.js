// The archive groups full-day ADS-B trajectories into legs. Airport candidates
// have already passed the runway distance and barometric altitude checks.
function historicalAeroRoute(hex,callsign,seconds,surfaceAirport=null) {
  const history=data.routeHistory;
  const legs=history?.legs[String(hex).toLowerCase()];
  if(!legs || !Number.isFinite(seconds))return null;
  const call=String(callsign||'').trim().toUpperCase();
  const nameMatches=leg=>!call || !leg[2] || call===leg[2];
  const matches=legs.filter(leg=>leg[0]<=seconds && seconds<=leg[1]);
  let chosen;
  if(surfaceAirport) {
    // A parked aircraft can change callsign and flight number at the gate.
    // Extend only an immediately adjacent leg with a matching transmitted ID
    // and a verified endpoint at this particular field.
    if(!call || matches.length>1)return null;
    const nearby=matches.length?matches:[
      legs.filter(leg=>leg[1]<seconds).at(-1),
      legs.find(leg=>leg[0]>seconds)
    ].filter(Boolean);
    const atField=id=>id && (history.airports[id]?.code===surfaceAirport || id===surfaceAirport);
    const groundMatch=nearby.filter(leg=>call===leg[2] && (
      (atField(leg[3]) && seconds>=leg[0]-2700 && seconds<=leg[0]+120) ||
      (atField(leg[4]) && seconds>=leg[1]-120 && seconds<=leg[1]+2700)
    ));
    if(groundMatch.length!==1)return null;
    chosen=groundMatch[0];
  } else {
    const available=matches.filter(nameMatches);
    if(available.length!==1)return null;
    chosen=available[0];
  }
  function endpoint(id,time) {
    const field=id && history.airports[id];
    return field ? {...field,ident:id,method:'Track estimate',time}:null;
  }
  return {from:endpoint(chosen[3],chosen[0]),to:endpoint(chosen[4],chosen[1])};
}
