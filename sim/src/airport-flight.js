// Interpolate the viewed ground span and its center together. For a long trip
// the camera pulls back to reveal the intervening geography, then descends
// into the same fitted field frame used by the rest of the map.
let airportFlight=null,airportFlightFrame=0,interruptedAirportReference=null;
const flightMotionPreference=matchMedia('(prefers-reduced-motion: reduce)');

function airportFlightIsActive(){return airportFlight!==null;}
function clearAirportFlightReference(){interruptedAirportReference=null;}
function airportFlightReference(fallback) {
  if(airportFlight)return airportFlight.reference;
  if(!showTerrain)return 0;
  return interruptedAirportReference?.id===airport.id?interruptedAirportReference.feet:fallback;
}

function flightCurve(distance,startSpan,endSpan) {
  if(distance<Math.min(startSpan,endSpan)*.00001){
    const scaleChange=Math.log(endSpan/startSpan);
    return {length:Math.abs(scaleChange),at:t=>({along:t,span:startSpan*Math.exp(t*scaleChange)})};
  }
  // Van Wijk and Nuij's continuous pan/zoom path. Distances and viewport
  // spans use the same Mercator units. asinh avoids subtractive cancellation.
  const rho2=2,shift=rho2*distance;
  const change=(endSpan-startSpan)*(endSpan+startSpan);
  const r0=-Math.asinh((change+shift*shift)/(2*shift*startSpan));
  const r1=-Math.asinh((change-shift*shift)/(2*shift*endSpan));
  const cos0=Math.cosh(r0),sin0=Math.sinh(r0);
  return {
    length:Math.abs(r1-r0),
    at(t){
      const r=r0+(r1-r0)*t;
      return {along:clamp(startSpan*(cos0*Math.tanh(r)-sin0)/shift,0,1),span:startSpan*cos0/Math.cosh(r)};
    }
  };
}

function fitAirportFlightDestination() {
  zoom=1;panX=panY=0;
  airportCamera();
}
function announceAirportFlight(message){
  const status=$('flight-status');
  if(status)status.textContent=message;
}
function cancelAirportFlight(){
  if(!airportFlight)return false;
  cancelAnimationFrame(airportFlightFrame);airportFlightFrame=0;
  // Every displayed pose is already encoded as offsets from the destination.
  // Preserve its field-reference plane too, even for a horizontal camera.
  interruptedAirportReference={id:airport.id,feet:airportFlight.reference};
  airportFlight=null;
  delete root.dataset.flying;announceAirportFlight('');
  return true;
}
function finishAirportFlight(){
  const flight=airportFlight;if(!flight)return;
  cancelAnimationFrame(airportFlightFrame);airportFlightFrame=0;
  airportFlight=null;clearAirportFlightReference();
  fitAirportFlightDestination();
  if(is3D && pitch!==flight.endPitch)setOrientation(flight.endPitch,yaw,false);
  delete root.dataset.flying;announceAirportFlight('Arrived at '+airport.name+' ('+airport.id+')');
  lastUiTime=-1;draw();save();
}

// Called before the other camera modes. ResizeObserver can change the viewport
// mid-flight; the endpoint is fitted again using the new W/H on every sample.
function applyAirportFlightCamera(){
  const flight=airportFlight;if(!flight)return false;
  fitAirportFlightDestination();
  const targetX=centerX,targetY=centerY,screenSpan=Math.min(W,H*1.3);
  const endSpan=screenSpan/baseScale,dx=targetX-flight.x,dy=targetY-flight.y;
  const curve=flightCurve(Math.hypot(dx,dy),flight.startSpan,endSpan);
  const t=flight.progress,tween=t*t*(3-2*t),pose=curve.at(tween);
  centerX=flight.x+dx*pose.along;centerY=flight.y+dy*pose.along;
  k=screenSpan/pose.span;zoom=k/baseScale;panX=centerX-targetX;panY=centerY-targetY;
  const reference=showTerrain?(data.fieldElevations[airport.id]||0):0;
  flight.reference=flight.startReference+(reference-flight.startReference)*tween;
  const tilt=flight.startPitch+(flight.endPitch-flight.startPitch)*tween;
  if(is3D && pitch!==tilt)setOrientation(tilt,yaw,false);
  return true;
}
function advanceAirportFlight(now){
  airportFlightFrame=0;
  if(!airportFlight)return;
  const flight=airportFlight;
  flight.progress=clamp((now-flight.started)/flight.duration,0,1);
  if(flight.progress>=1 || document.hidden || flightMotionPreference.matches){
    finishAirportFlight();return;
  }
  draw();
  if(airportFlight===flight)airportFlightFrame=requestAnimationFrame(advanceAirportFlight);
}
function flyToAirport(field) {
  if(!field || !airports.has(field.id))return;
  if((field.id==='IAD')!==iadActive){
    const destination=new URL(window.location.href);
    destination.search=new URLSearchParams({airport:field.id,view:field.id==='IAD'?'iad-terminal':'surface',
      t:Math.floor(time),speed,dimension:is3D?'3':'2'});
    window.location.assign(destination.href);return;
  }
  const startReference=mapReferenceFeet();
  const x=centerX,y=centerY,scale=k,initialPitch=pitch;
  cancelAirportFlight();clearAirportFlightReference();
  airport=field;airportMenu.value=field.id;view='surface';$('extent').value=view;
  selected='';focusedGate='';lastUiTime=-1;
  const endPitch=is3D && initialPitch>75?62:initialPitch;
  const sized=Number.isFinite(scale)&&scale>0&&W>0&&H>0;
  fitGround();
  if(!sized || document.hidden || flightMotionPreference.matches){
    if(is3D)setOrientation(endPitch,yaw,false);
    announceAirportFlight('Arrived at '+field.name+' ('+field.id+')');draw();save();return;
  }
  fitAirportFlightDestination();
  const screenSpan=Math.min(W,H*1.3),startSpan=screenSpan/scale,endSpan=screenSpan/baseScale;
  const distance=Math.hypot(centerX-x,centerY-y),magnification=Math.abs(Math.log(startSpan/endSpan));
  if(distance*baseScale<.5 && magnification<.001 && endPitch===initialPitch){
    announceAirportFlight('Arrived at '+field.name+' ('+field.id+')');draw();save();return;
  }
  const length=flightCurve(distance,startSpan,endSpan).length;
  airportFlight={x,y,startSpan,startPitch:initialPitch,endPitch,startReference,reference:startReference,
    progress:0,started:performance.now(),duration:clamp(680+330*length+Math.abs(initialPitch-endPitch)*9,710,3250)};
  root.dataset.flying=field.id;
  announceAirportFlight('Flying to '+field.name+' ('+field.id+')');
  draw();
  if(airportFlight)airportFlightFrame=requestAnimationFrame(advanceAirportFlight);
}

document.addEventListener('visibilitychange',()=>{if(document.hidden)finishAirportFlight();});
flightMotionPreference.addEventListener('change',event=>{if(event.matches)finishAirportFlight();});
