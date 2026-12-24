// The route the aircraft actually flew, drawn at its recorded height: a
// translucent road ahead and a thin trace behind.
let showFlightPath=query.get('path')!=='0';
function flightPathSamples(point,from,to,step){
  const segment=point.segment,points=segment.points,out=[];
  if(segment.kind)return out;
  for(let at=Math.ceil(Math.max(segment.start,from)/step)*step;at<=Math.min(segment.end,to);at+=step){
    const p=flightViewSmoothPosition(points,at)??flightViewSample(points,at);
    if(!Number.isFinite(p.alt))continue;
    const i=bracket(points,at);
    if(points[i+1] && points[i+1][0]-points[i][0]>60)break;
    out.push({at,lon:p.lon,lat:p.lat,raw:p.alt,
      alt:displayTrafficAltitude(segment,at,p.alt,flightAirAt(point,time).baro)});
  }
  return out;
}
function paintFlightPath(c,camera,point,chase){
  if(!showFlightPath || point.segment.kind || aircraftFollowWaiting())return;
  const half=chase?Math.min(18,camera.frame.span*.32):15,drop=chase?2:7;
  const ahead=flightPathSamples(point,time+(chase?.6:1.4),time+75,1);
  if(ahead.length<2)return;
  const rails=ahead.map((p,i)=>{
    const a=ahead[Math.max(0,i-1)],b=ahead[Math.min(ahead.length-1,i+1)],cos=Math.cos(p.lat*radians);
    let e=flightViewAngleDelta(b.lon-a.lon)*cos,n=b.lat-a.lat;const l=Math.hypot(e,n)||1;e/=l;n/=l;
    const dx=n*half/(flightViewMetresPerDegree*cos),dy=-e*half/flightViewMetresPerDegree,alt=p.alt-drop/flightViewFeetToMetres;
    return {at:p.at,l:camera.project(p.lon-dx,p.lat-dy,alt),r:camera.project(p.lon+dx,p.lat+dy,alt)};
  });
  c.save();c.lineJoin='round';
  for(let i=rails.length-1;i>0;i--){
    const a=rails[i-1],b=rails[i];
    if(!a.l||!a.r||!b.l||!b.r)continue;
    const age=(a.at-time)/75,fade=Math.min(1,(a.at-time)/4)*(1-age)**1.2;
    if(fade<=.01)continue;
    c.globalAlpha=fade*(a.at%5<1?.44:.15);
    c.fillStyle='#ff6be0';c.beginPath();
    c.moveTo(a.l.x,a.l.y);c.lineTo(b.l.x,b.l.y);c.lineTo(b.r.x,b.r.y);c.lineTo(a.r.x,a.r.y);c.closePath();c.fill();
    c.globalAlpha=fade*.8;c.strokeStyle='#ff9deb';c.lineWidth=clamp(420/a.l.z,.6,1.8);
    c.beginPath();c.moveTo(a.l.x,a.l.y);c.lineTo(b.l.x,b.l.y);c.moveTo(a.r.x,a.r.y);c.lineTo(b.r.x,b.r.y);c.stroke();
  }
  c.restore();
}
