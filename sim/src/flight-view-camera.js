// A local east/north/up frame in metres. Archive coordinates are ten-thousandths
// of a degree, altitudes are feet MSL, and courses are clockwise from true north.
const flightViewMetresPerDegree=111319.49079327358;
const flightViewFeetToMetres=.3048;
function flightViewAngleDelta(degrees){
  return ((degrees+180)%360+360)%360-180;
}
// At a stand, a few metres of GPS wander do not describe a turn. Retain the
// last observed heading/moving course on this leg when a parked report omits it.
const flightViewTaxiCourses=new WeakMap();
function flightViewParkedCourse(segment,at){
  let courses=flightViewTaxiCourses.get(segment);
  if(!courses){
    courses=[];
    let course=null;
    for(let i=0;i<segment.points.length;i++){
      const row=segment.points[i],prev=segment.points[i-1];
      if(Number.isFinite(row[5]))course=row[5];
      else if(prev && (row[4]>1 || prev[4]>1)){
        const east=flightViewAngleDelta((row[2]-prev[2])/10000)*Math.cos(row[1]*radians/10000);
        const north=(row[1]-prev[1])/10000;
        if(Math.hypot(east,north)*flightViewMetresPerDegree>1.5)course=Math.atan2(east,north)/radians;
      }
      courses.push(course);
    }
    flightViewTaxiCourses.set(segment,courses);
  }
  return courses[Math.max(0,bracket(segment.points,at))];
}
function flightViewSample(points,at){
  const index=Math.max(0,bracket(points,at));
  const a=points[index],b=points[index+1]||a;
  const f=b[0]>a[0]?clamp((at-a[0])/(b[0]-a[0]),0,1):0;
  const lonDelta=flightViewAngleDelta((b[2]-a[2])/10000);
  const lat=(a[1]+(b[1]-a[1])*f)/10000,lon=a[2]/10000+lonDelta*f;
  const alt=Number.isFinite(a[3]) && Number.isFinite(b[3])?a[3]+f*(b[3]-a[3]):null;
  let course=null,singleCourseFix=null;
  if(Number.isFinite(a[5]) && Number.isFinite(b[5])){
    course=a[5]+f*flightViewAngleDelta(b[5]-a[5]);
    if(a===b)singleCourseFix=a;
  }else if(Number.isFinite(a[5]) || Number.isFinite(b[5])){
    singleCourseFix=Number.isFinite(a[5])?a:b;
    course=singleCourseFix[5];
  }else{
    const east=lonDelta*Math.cos(lat*radians),north=(b[1]-a[1])/10000;
    if(Math.hypot(east,north)*flightViewMetresPerDegree>1.5){
      course=Math.atan2(east,north)/radians;
      singleCourseFix=a;
    }
  }
  return {lat,lon,alt,course,singleCourseFix};
}

// Fixes arrive every few seconds. A cubic through them, with tangents taken
// from their neighbors, passes each report exactly and keeps velocity
// continuous, so the camera doesn't jerk at every fix.
function flightViewSmoothPosition(points,at){
  const i=clamp(bracket(points,at),0,Math.max(0,points.length-2)),a=points[i],b=points[i+1];
  if(!b || b[0]<=a[0] || at<=a[0] || at>=b[0] || b[0]-a[0]>30)return null;
  const p=points[i-1],n=points[i+2],span=b[0]-a[0],u=(at-a[0])/span;
  const usable=(q,r)=>q && Math.abs(r[0]-q[0])>.4 && Math.abs(r[0]-q[0])<=30;
  function axis(value){
    const slope=(value(b)-value(a))/span;
    let start=usable(p,a)?(value(b)-value(p))/(b[0]-p[0]):slope;
    let end=usable(n,b)?(value(n)-value(a))/(n[0]-a[0]):slope;
    // Limit tangents to the measured direction so a stop never overshoots.
    const hold=t=>slope===0?0:clamp(t/slope,0,3)*slope;
    start=hold(start);end=hold(end);
    const u2=u*u,u3=u2*u;
    return value(a)*(2*u3-3*u2+1)+start*span*(u3-2*u2+u)+value(b)*(3*u2-2*u3)+end*span*(u3-u2);
  }
  return {
    lat:axis(q=>q[1])/10000,
    lon:flightViewAngleDelta(a[2]/10000+axis(q=>flightViewAngleDelta((q[2]-a[2])/10000))),
    alt:Number.isFinite(a[3]) && Number.isFinite(b[3])?axis(q=>q[3]):null,
  };
}

// Sample on both sides of the replay time, confined to this continuous leg.
// This keeps seeks repeatable and never carries an attitude across a report gap.
function flightViewAttitude(point,replayTime){
  const seg=point.segment,points=seg.points;
  const at=clamp(replayTime,seg.start,seg.end);
  const window=seg.kind?2:4;
  const beforeAt=Math.max(seg.start,at-window),afterAt=Math.min(seg.end,at+window);
  const before=flightViewSample(points,beforeAt);
  const current=flightViewSample(points,at);
  const after=flightViewSample(points,afterAt);
  const middle=Number.isFinite(point.bearing)?point.bearing:current.course;
  const parked=point.status==='parked' || (Number.isFinite(point.speed) && point.speed<1);
  let course=parked && seg.kind?flightViewParkedCourse(seg,at):middle;
  if(!parked){
    let east=0,north=0;
    for(const [bearing,weight] of [[before.course,1],[middle,2],[after.course,1]]){
      if(!Number.isFinite(bearing))continue;
      east+=weight*Math.sin(bearing*radians);north+=weight*Math.cos(bearing*radians);
    }
    if(Math.hypot(east,north)>.001)course=Math.atan2(east,north)/radians;
  }
  if(Number.isFinite(course))course=(course%360+360)%360;
  const east=flightViewAngleDelta(after.lon-before.lon)*Math.cos(point.lat*radians);
  const distance=Math.hypot(east,after.lat-before.lat)*flightViewMetresPerDegree;
  let pathAngle=0, pitchValid=false;
  if(!seg.kind && distance>12 && Number.isFinite(before.alt) && Number.isFinite(after.alt)){
    pathAngle=clamp(Math.atan2((after.alt-before.alt)*flightViewFeetToMetres,distance)/radians,-22,22);
    pitchValid=true;
  }
  // Illustrative coordinated-turn bank from the observed rate of change of
  // ground track. Aircraft attitude, wind and true airspeed are not recorded.
  let bank=0, bankValid=false;
  if(!seg.kind && point.status==='tracked' && point.speed>=25 && afterAt-beforeAt>=4 &&
     Number.isFinite(before.course) && Number.isFinite(after.course)){
    const turn=flightViewAngleDelta(after.course-before.course);
    if(Math.abs(turn)<45){
      const turnRate=turn*radians/(afterAt-beforeAt),speed=point.speed*.514444;
      bank=clamp(Math.atan2(speed*turnRate,9.80665)/radians,-30,30);
      // Reusing one heading or one position-derived chord at both times
      // cannot establish a turn rate for an attitude instrument.
      bankValid=!before.singleCourseFix || before.singleCourseFix!==after.singleCourseFix;
    }
  }
  return {course,pathAngle,bank,attitudeValid:pitchValid && bankValid};
}

// `view` optionally turns the pilot's head or the chase boom, and can widen the
// painted frame so a banked picture still reaches every corner.
function makeFlightViewCamera(reported,mode,width,height,replayTime,waiting=false,quarterChase=false,view=null){
  if(!reported?.segment?.points?.length || width<=0 || height<=0)return null;
  let point=reported;
  if(!waiting && reported.status==='tracked'){
    const smooth=flightViewSmoothPosition(reported.segment.points,replayTime);
    if(smooth)point={...reported,lat:smooth.lat,lon:smooth.lon,alt:smooth.alt??reported.alt};
  }
  const attitude=flightViewAttitude(point,replayTime),{course,pathAngle}=attitude;
  const bank=waiting?0:attitude.bank;
  const track=course??0,sinTrack=Math.sin(track*radians),cosTrack=Math.cos(track*radians);
  const frame=getAircraftProfile(point.segment,replayTime);
  const ground=Boolean(point.segment.kind);
  const sampleGround=(lon,lat)=>showTerrain?(landformElevation(lon,lat)??0):0;
  const altitude=flightSceneAltitude(point,replayTime)*flightViewFeetToMetres;
  // Pressure altitude on final can put an observed aircraft below the DEM.
  // Keep the rendered fuselage above the local surface, preserving its reports.
  let floor=ground?altitude:sampleGround(point.lon,point.lat);
  const transitions=runwayAnchors.get(point.segment);
  if(transitions){
    for(const anchor of transitions){
      if(Math.abs(replayTime-anchor.time)<150)floor=Math.max(floor,airfieldElevation(anchor.airport)*flightViewFeetToMetres);
    }
  }
  const targetUp=Math.max(altitude,floor+frame.groundHeight);
  const target={lon:point.lon,lat:point.lat,alt:targetUp/flightViewFeetToMetres};
  const chase=mode==='chase';
  let advance=chase?-Math.max(42,frame.length*(quarterChase?1.65:2.65)):frame.length*.32;
  let lateral=chase && quarterChase?-advance*.55:0;
  const boom=chase && view && (view.yaw || view.pitch || view.zoom!==1);
  let boomRise=0;
  if(boom){
    const reach=-advance*Math.hypot(1,.28)/view.zoom;
    const lift=clamp(Math.atan(.28)/radians-view.pitch,-8,72)*radians,swing=view.yaw*radians;
    boomRise=reach*Math.sin(lift);
    advance=-reach*Math.cos(lift)*Math.cos(swing);lateral=-reach*Math.cos(lift)*Math.sin(swing);
  }
  let heading=track+Math.atan2(-lateral,chase?-advance:1)/radians;
  let sinH=Math.sin(heading*radians),cosH=Math.cos(heading*radians);
  const rise=boom?boomRise:chase?-advance*(quarterChase?.45:.28):Math.max(.7,frame.groundHeight*.32);
  const lat=point.lat+(advance*cosTrack-lateral*sinTrack)/flightViewMetresPerDegree;
  const lonDegree=flightViewMetresPerDegree*Math.max(.000001,Math.cos(lat*radians));
  const lon=flightViewAngleDelta(point.lon+(advance*sinTrack+lateral*cosTrack)/lonDegree);
  let eyeUp=targetUp+rise+advance*Math.tan(pathAngle*radians);
  if(!ground)eyeUp=Math.max(eyeUp,sampleGround(lon,lat)+2);
  const alt=eyeUp/flightViewFeetToMetres;
  // Look just ahead of the aircraft in chase view, leaving space for traffic
  // above the model. If a ridge lifts the camera, keep its subject in frame.
  let pitch=chase?Math.atan2(targetUp-eyeUp,Math.hypot(advance,lateral))/radians+(quarterChase?5:10):pathAngle;
  let roll=chase?0:bank;
  if(!chase && view && (view.yaw || view.pitch)){
    // Turn the head within the banked airframe, then read the result back as
    // the heading, pitch and roll that the scenery renderers expect.
    const cp0=Math.cos(pitch*radians),sp0=Math.sin(pitch*radians),cr=Math.cos(roll*radians),sr=Math.sin(roll*radians);
    const mix=(a,b,p,q)=>a.map((v,i)=>v*p+b[i]*q);
    const level=[cosH,-sinH,0],lift=[-sp0*sinH,-sp0*cosH,cp0];
    const ahead=[cp0*sinH,cp0*cosH,sp0],right=mix(level,lift,cr,-sr),up=mix(lift,level,cr,sr);
    const cy=Math.cos(view.yaw*radians),sy=Math.sin(view.yaw*radians);
    const side=mix(ahead,right,cy,sy),wing=mix(right,ahead,cy,-sy);
    const gaze=mix(side,up,Math.cos(view.pitch*radians),Math.sin(view.pitch*radians));
    heading=Math.atan2(gaze[0],gaze[1])/radians;sinH=Math.sin(heading*radians);cosH=Math.cos(heading*radians);
    pitch=Math.asin(clamp(gaze[2],-1,1))/radians;
    const sp1=Math.sin(pitch*radians),cp1=Math.cos(pitch*radians);
    roll=Math.atan2(-(wing[0]*-sp1*sinH+wing[1]*-sp1*cosH+wing[2]*cp1),wing[0]*cosH-wing[1]*sinH)/radians;
  }
  pitch=clamp(pitch,-62,62);
  const sinP=Math.sin(pitch*radians),cosP=Math.cos(pitch*radians);
  const near=1.5,lens=view && !chase?view.zoom:1;
  const focal=lens*Math.min(height/(2*Math.tan(27.5*radians)),width/(2*Math.tan(32.5*radians)));
  // Less than half a degree of bank is within the noise of the estimate.
  if(!view || Math.abs(roll)<.5)roll=0;
  const frameWidth=width,frameHeight=height;
  if(roll){
    // Step the overscan so a rolling turn reuses the same raster buffers.
    const edge=Math.min(90,Math.ceil(Math.abs(roll)/8)*8)*radians,diagonal=Math.hypot(width,height);
    width=Math.ceil(Math.min(diagonal,frameWidth*Math.cos(edge)+frameHeight*Math.sin(edge)));
    height=Math.ceil(Math.min(diagonal,frameHeight*Math.cos(edge)+frameWidth*Math.sin(edge)));
  }
  const horizonY=height/2+focal*Math.tan(pitch*radians);
  function toView(worldLon,worldLat,worldAlt){
    const east=flightViewAngleDelta(worldLon-lon)*lonDegree;
    const north=(worldLat-lat)*flightViewMetresPerDegree;
    const up=(worldAlt-alt)*flightViewFeetToMetres,forward=sinH*east+cosH*north;
    return {x:cosH*east-sinH*north,y:cosP*up-sinP*forward,z:cosP*forward+sinP*up};
  }
  function toScreen(vertex){
    const scale=focal/vertex.z;
    return {x:width/2+scale*vertex.x,y:height/2-scale*vertex.y};
  }
  function project(worldLon,worldLat,worldAlt){
    const v=toView(worldLon,worldLat,worldAlt);
    return v.z>=near?{...toScreen(v),z:v.z}:null;
  }
  const attitudeValid=!waiting && attitude.attitudeValid;
  // A unit direction in the same view space, for symbols at infinity.
  function direction(bearing,elevation){
    const c=Math.cos(elevation*radians),east=c*Math.sin(bearing*radians),north=c*Math.cos(bearing*radians),up=Math.sin(elevation*radians);
    const forward=sinH*east+cosH*north;
    return {x:cosH*east-sinH*north,y:cosP*up-sinP*forward,z:cosP*forward+sinP*up};
  }
  return {roll,frameWidth,frameHeight,direction,lon,lat,alt,heading,course,pitch,pathAngle,bank,attitudeValid,frame,target,width,height,focal,near,horizonY,toView,toScreen,project};
}

// Scenery is painted level in an overscanned frame and rotated once. Aircraft,
// labels and the HUD instead project straight into the banked display frame.
function flightDisplayCamera(camera){
  if(!camera.roll)return Object.assign(camera,{scenePoint:(x,y)=>({x,y})});
  const c=Math.cos(camera.roll*radians),s=Math.sin(camera.roll*radians);
  const width=camera.frameWidth,height=camera.frameHeight,focal=camera.focal;
  const turn=v=>({x:v.x*c-v.y*s,y:v.x*s+v.y*c,z:v.z});
  const toView=(lon,lat,alt)=>turn(camera.toView(lon,lat,alt));
  const toScreen=v=>({x:width/2+focal*v.x/v.z,y:height/2-focal*v.y/v.z});
  return {...camera,width,height,toView,toScreen,
    direction:(bearing,elevation)=>turn(camera.direction(bearing,elevation)),
    project(lon,lat,alt){const v=toView(lon,lat,alt);return v.z>=camera.near?{...toScreen(v),z:v.z}:null;},
    scenePoint(x,y){
      const dx=x-width/2,dy=y-height/2;
      return {x:camera.width/2+dx*c-dy*s,y:camera.height/2+dx*s+dy*c};
    }};
}
