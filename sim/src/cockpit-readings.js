// Vertical speed is an altitude trend in ft/min. Use a centered 20 s
// interval so that a seek or change in playback speed gives the same reading.
// Resolve both ends only within this airborne leg and preserve missing data.
function cockpitVerticalSpeed(segment,time){
  const points=segment.points;
  const from=Math.max(segment.start,time-10),to=Math.min(segment.end,time+10);
  if(to-from<5)return null;
  let change=0;
  for(let i=Math.max(0,bracket(points,from));i+1<points.length && points[i][0]<to;i++){
    const a=points[i],b=points[i+1],duration=b[0]-a[0];
    if(!Number.isFinite(a[3]) || !Number.isFinite(b[3]) || duration<=0 || duration>60)return null;
    const overlap=Math.min(b[0],to)-Math.max(a[0],from);
    change+=(b[3]-a[3])*overlap/duration;
  }
  return change*60/(to-from);
}

function cockpitSurfaceTrack(point,time){
  // Surface records can contain nose heading. Positions give the direction
  // actually traveled, including pushback and verified runway transitions.
  const segment=point.segment;
  const handoff=point.status==='handoff'?nextDisplayInterval.get(segment)?.next:null;
  const a=flightViewSample(segment.points,handoff?segment.end:Math.max(segment.start,time-4));
  const b=handoff?flightViewSample(handoff.points,handoff.start):
    flightViewSample(segment.points,Math.min(segment.end,time+4));
  const east=flightViewAngleDelta(b.lon-a.lon)*Math.cos(point.lat*radians),north=b.lat-a.lat;
  if(Math.hypot(east,north)*flightViewMetresPerDegree<4)return null;
  return (Math.atan2(east,north)/radians+360)%360;
}

function cockpitReadings(point,camera,replayTime,gap){
  const airborne=Boolean(point && !point.segment.kind);
  const missing=Boolean(gap || !point || point.status==='lastSeen');
  const speed=!missing && Number.isFinite(point.speed)?point.speed:null;
  // Ground rows use zero as an encoding placeholder. Preserve genuine zero
  // and negative reported altitudes on airborne rows.
  const altitude=airborne && !missing && Number.isFinite(point.alt)?point.alt:null;
  const continuous=!missing && point.status==='tracked' &&
    replayTime>=point.segment.start && replayTime<=point.segment.end;
  let course=null;
  if(!missing && point.status!=='parked' && (speed===null || speed>1)){
    if(point.status==='handoff' || (!airborne && continuous))course=cockpitSurfaceTrack(point,replayTime);
    else if(airborne && Number.isFinite(point.bearing))course=(point.bearing%360+360)%360;
  }
  const verticalSpeed=continuous && altitude!==null?cockpitVerticalSpeed(point.segment,replayTime):null;
  const attitudeValid=verticalSpeed!==null && Boolean(camera?.attitudeValid);
  return {
    speed,altitude,course,verticalSpeed,airborne,gap:missing,attitudeValid,
    pitch:attitudeValid?camera.pathAngle:null,bank:attitudeValid?camera.bank:null
  };
}
