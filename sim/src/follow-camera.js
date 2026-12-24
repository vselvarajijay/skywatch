// Pan is stored relative to the existing map view so releasing follow starts
// manual navigation exactly where the aircraft was last displayed.
let aircraftFollow=null;
let releasedFollowReference=null;
function aircraftFollowId(){return aircraftFollow?.id || '';}
function aircraftFollowWaiting(){return Boolean(aircraftFollow?.waiting);}
function aircraftFollowGapText(){
  if(!aircraftFollowWaiting())return '';
  if(!aircraftFollow.reports?.before)return 'Before first report';
  if(!aircraftFollow.reports?.after)return aircraftFollow.singleReport?'Only one report':'Track ended';
  return 'Waiting for report';
}
function setManualCameraReference(feet){releasedFollowReference={view,airport:airport.id,feet};}
function aircraftFollowReference(fallback){
  if(aircraftFollow)return aircraftFollow.reference;
  if(releasedFollowReference?.view===view && releasedFollowReference.airport===airport.id)
    return releasedFollowReference.feet;
  return fallback;
}

function canFollowAircraft(point){
  return Boolean(point && (!point.segment.kind || point.segment.kind==='aircraft'));
}
function startAircraftFollow(point){
  if(!canFollowAircraft(point) || point.segment.id!==selected)return false;
  if(aircraftFollow?.id===selected)return true;
  cancelAirportFlight();
  releasedFollowReference=null;
  const first=adjacentFollowReports(selected,-1).after,last=adjacentFollowReports(selected,recordingSeconds).before;
  const singleReport=Boolean(first && last && Math.abs(last.at-first.at)<.21);
  aircraftFollow={id:selected,fix:point,singleReport,reference:Number.isFinite(point.displayAlt)?point.displayAlt:0,waiting:false,reports:null};
  return true;
}
function stopAircraftFollow(resetReference=false){
  const wasFollowing=Boolean(aircraftFollow);
  if(resetReference)releasedFollowReference=null;
  else if(aircraftFollow)releasedFollowReference={view,airport:airport.id,feet:aircraftFollow.reference};
  aircraftFollow=null;
  return wasFollowing;
}
function applyAircraftFollowCamera(){
  if(!aircraftFollow)return;
  if(aircraftFollow.id!==selected || airportFlightIsActive()){
    stopAircraftFollow(airportFlightIsActive());
    return;
  }
  // Interpolate only this transponder's reports before projecting the scene.
  // Shared leg arbitration covers taxi, runway handoffs and brief reception gaps.
  const local=trafficPositionsAt(time,false,aircraftFollow.id).get(aircraftFollow.id);
  const point=selectedFlightAt(time,local);
  if(point && !canFollowAircraft(point)){
    stopAircraftFollow();return;
  }
  aircraftFollow.waiting=!point || point.status==='lastSeen';
  aircraftFollow.reports=aircraftFollow.waiting?adjacentFollowReports(selected,time):null;
  if(point)aircraftFollow.fix=point;
  else if(aircraftFollow.reports){
    const {before,after}=aircraftFollow.reports;
    const known=followReportPoint(before || after);
    if(known)aircraftFollow.fix=known;
  }
  const fix=aircraftFollow.fix;
  const originX=centerX-panX,originY=centerY-panY;
  centerX=fix.lon;centerY=merc(fix.lat);
  panX=centerX-originX;panY=centerY-originY;

  // Change the camera's elevation reference rather than sliding a distant
  // ground point under the target. This remains exact even at 90° pitch,
  // where panning the ground in depth cannot move an airborne symbol vertically.
  const feet=Number.isFinite(fix.displayAlt)?fix.displayAlt:0;
  let reference=feet;
  if(is3D && pitch>75){
    const blend=(pitch-75)/15,profileMix=blend*blend*(3-2*blend);
    const referenceRise=.2*H*profileMix;
    const pixelsPerFoot=k*.3048/(111319.49079327358*Math.cos(fix.lat*radians));
    reference-=referenceRise/(pixelsPerFoot*Math.sin(pitch*radians));
  }
  aircraftFollow.reference=reference;
}

function drawMissingFollowMarker(){
  if(!aircraftFollow?.waiting)return;
  const p=aircraftFollow.fix;
  const [x,y]=projectTrack(p.lon,p.lat,p.displayAlt);
  if(!inView(x,y))return;
  ctx.save();ctx.strokeStyle='#a8c5b4';ctx.fillStyle='#d0dfd6';
  ctx.lineWidth=1.3;ctx.setLineDash([3,4]);ctx.beginPath();ctx.arc(x,y,10,0,2*Math.PI);ctx.stroke();
  ctx.setLineDash([]);ctx.font='500 10px ui-monospace,monospace';ctx.textBaseline='middle';ctx.textAlign='left';
  const previous=aircraftFollow.reports?.before;
  const label=(previous?'Last report':'First report')+' · '+clock(Math.max(0,Math.min(recordingSeconds,p.lastReport)))+' '+meridiem(p.lastReport);
  const width=ctx.measureText(label).width,x0=x+15;
  ctx.fillStyle='#121a17ed';ctx.fillRect(x0-3,y-8,width+6,16);
  ctx.fillStyle='#cbdad2';ctx.fillText(label,x0,y);ctx.restore();
}
