// Runway geometry for the HUD and vertical profile, computed from surveyed
// thresholds. It is a geometric reference, not a recorded ILS signal.
const flightRunwayEnds=[];
for(const field of geo.airports){
  const names=(layouts.airports[field.id]?.features??[]).filter(f=>f.kind==='runway' && /^\d\d?[LCR]?\/\d\d?[LCR]?$/.test(f.name??''));
  const cos=Math.cos(field.lat*radians),metres=flightViewMetresPerDegree;
  for(const [a,b] of field.runways??[]){
    const east=(b[0]-a[0])*metres*cos,north=(b[1]-a[1])*metres,length=Math.hypot(east,north);
    if(length<300)continue;
    const middle=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    let name=null,closest=Infinity;
    for(const f of names){
      if(!f.label)continue;
      // Dulles stores a corner for its map label; use the strip's middle.
      let at=f.label;
      if(field.id==='IAD'){
        const ring=f.geometry.coordinates[0],xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]);
        at=[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2];
      }
      const d=Math.hypot((at[0]-middle[0])*cos,at[1]-middle[1])*metres;
      const parts=f.name.split('/').map(n=>parseInt(n,10)*10);
      // Runway numbers are magnetic; allow for local variation either way.
      const turn=Math.min(...parts.map(n=>Math.abs(flightViewAngleDelta(Math.atan2(east,north)/radians-n))));
      if(turn<24 && d<closest){closest=d;name=f.name;}
    }
    if(closest>500)name=null;
    for(const [threshold,end,sign] of [[a,b,1],[b,a,-1]]){
      const course=(Math.atan2(sign*east,sign*north)/radians+360)%360;
      const label=name?.split('/').sort((p,q)=>Math.abs(flightViewAngleDelta(parseInt(p,10)*10-course))-Math.abs(flightViewAngleDelta(parseInt(q,10)*10-course)))[0]??'';
      flightRunwayEnds.push({field,threshold,end,course,length,label,cos,width:length>3000?60:length>2000?45:length>1200?30:22});
    }
  }
}
function flightRunwayPoint(runway,along,across){
  const h=runway.course*radians,s=Math.sin(h),c=Math.cos(h),m=flightViewMetresPerDegree;
  return [runway.threshold[0]+(s*along+c*across)/(m*runway.cos),runway.threshold[1]+(c*along-s*across)/m];
}
function flightApproachAt(lon,lat,altitudeFt,course){
  if(!Number.isFinite(course))return null;
  let best=null;
  for(const runway of flightRunwayEnds){
    if(Math.abs(flightViewAngleDelta(course-runway.course))>18)continue;
    const east=flightViewAngleDelta(lon-runway.threshold[0])*flightViewMetresPerDegree*runway.cos;
    const north=(lat-runway.threshold[1])*flightViewMetresPerDegree;
    if(Math.abs(east)>24000 || Math.abs(north)>24000)continue;
    const h=runway.course*radians,before=-(east*Math.sin(h)+north*Math.cos(h)),across=east*Math.cos(h)-north*Math.sin(h);
    if(before<60 || before>22000 || Math.abs(across)>Math.max(160,before*.08))continue;
    const elevation=data.fieldElevations[runway.field.id]||0,height=(altitudeFt-elevation)*flightViewFeetToMetres;
    if(height<4 || height>before*.16+120)continue;
    // Fifty feet over the threshold puts a three-degree path's origin 291 m beyond.
    const slope=Math.atan2(height,before+291)/radians;
    if(before>2500 && (slope<1.6 || slope>6))continue;
    const score=Math.abs(across)/(before+1500);
    if(!best || score<best.score)best={runway,score,before,across,height,elevation,
      glide:slope,lateral:Math.atan2(across,before+runway.length)/radians};
  }
  return best;
}
