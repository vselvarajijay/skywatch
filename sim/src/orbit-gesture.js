// A continuous twist uses the object picked at first contact. A moving aircraft
// supplies a fresh position every replay frame until that gesture ends.
let activeMapOrbit=null,orbitGeneration=0;
function beginMapOrbit(x,y){
  const world=resolveOrbitHit(x,y);
  const anchor=world && captureOrbitAnchor(world,x,y);
  return {anchor,world,x,y,generation:orbitGeneration,committed:false};
}
function finishMapOrbit(session){
  if(activeMapOrbit!==session || !session)return;
  activeMapOrbit=null;
}
function resetMapOrbit(){
  orbitGeneration++;
  activeMapOrbit=null;
}
function orbitWorldAt(session){
  const original=session.anchor.world;
  if(original.kind==='mobile-lounge'){
    const unit=iadLounges.positions(time).find(unit=>unit.id===original.id);
    if(unit)session.world={...original,lon:unit.lon,lat:unit.lat};
  }else if(original.kind==='aircraft' || original.kind==='vehicle'){
    const regional=trafficPositionsAt(time,false,original.id).get(original.id);
    const p=original.id===selected ? selectedFlightAt(time,regional) : regional;
    if(p)session.world={...original,lon:p.lon,lat:p.lat,alt:p.displayAlt??0};
  }
  return session.world;
}
function moveMapOrbit(session,dx,dy,rotation){
  if(!session?.anchor || session.generation!==orbitGeneration || (session.committed && activeMapOrbit!==session))return false;
  if(!session.committed){
    const id=aircraftFollowId(),w=session.world;
    if(id){
      // Pinching while following keeps the flight in view. A deliberate orbit
      // around a different visible object gives the camera to that object.
      if(w.id===id || w.kind==='ground' || w.kind==='terrain')return false;
      if(!rotation){session.pinched=true;return false;}
      if(session.pinched)session.anchor=captureOrbitAnchor(orbitWorldAt(session),session.x,session.y);
      stopAircraftFollow();
    }
    session.committed=true;
    activeMapOrbit=session;
  }
  session.x+=dx;session.y+=dy;
  return true;
}
function applyMapOrbit(){
  const session=activeMapOrbit;
  if(!session || airportFlightIsActive() || aircraftFollowId())return;
  placeOrbitAnchor(session.anchor,session.x,session.y,k,orbitWorldAt(session));
}
