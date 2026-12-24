// Projected longitude, Mercator northing and height use the same angular units
// as the map camera. One component along the sightline remains free when
// pinning a world point to a screen pixel; retain its depth across the turn.
const orbitDegreesPerFoot=.3048/111319.49079327358;
function captureOrbitAnchor(world,x,y){
  if(!world || ![world.lon,world.lat,x,y,k].every(Number.isFinite) || k<=0)return null;
  const alt=Number.isFinite(world.alt)?world.alt:0;
  const [px,py]=projectTrack(world.lon,world.lat,alt);
  const tilt=(cam?.pitch || 0)*radians,bearing=(cam?.yaw || 0)*radians;
  const north=merc(world.lat)-centerY,east=world.lon-centerX;
  const forward=Math.sin(bearing)*east+Math.cos(bearing)*north;
  const reference=cam?.referenceFt || 0;
  const referenceHeight=reference*orbitDegreesPerFoot*Math.cosh(centerY*radians);
  const height=alt*orbitDegreesPerFoot/Math.cos(world.lat*radians);
  const depth=Math.sin(tilt)*forward-Math.cos(tilt)*(height-referenceHeight);
  return {world,depth,offsetX:px-x,offsetY:py-y};
}
function placeOrbitAnchor(anchor,x,y,scale,world=anchor?.world){
  if(!anchor || !world || ![x,y,scale,world.lon,world.lat].every(Number.isFinite) || scale<=0)return false;
  const next=makeMapCamera(scale);
  const tilt=(next?.pitch || 0)*radians,bearing=(next?.yaw || 0)*radians;
  const sp=Math.sin(tilt),cp=next?.pitch===90?0:Math.cos(tilt);
  const sy=Math.sin(bearing),cy=Math.cos(bearing);
  const across=(x+anchor.offsetX-W/2)/scale;
  const vertical=((next?.pivotY ?? H/2)-y-anchor.offsetY)/scale;
  let forward=cp*vertical+sp*anchor.depth;
  let up=sp*vertical-cp*anchor.depth;
  // A near-horizontal camera renders a finite depth slice. Keep the anchor
  // inside it on a simultaneous steep tilt and large zoom or altitude change.
  if(Number.isFinite(next?.clipDepth) && Math.abs(forward)*scale>=next.clipDepth*.95){
    forward=Math.sign(forward)*next.clipDepth*.95/scale;
    up=(vertical-cp*forward)/sp;
  }
  const cx=world.lon-cy*across-sy*forward;
  const ny=merc(world.lat)+sy*across-cy*forward;
  const height=(Number.isFinite(world.alt)?world.alt:0)*orbitDegreesPerFoot/Math.cos(world.lat*radians);
  panX+=cx-centerX;panY+=ny-centerY;
  centerX=cx;centerY=ny;
  if(is3D)setManualCameraReference((height-up)/(orbitDegreesPerFoot*Math.cosh(ny*radians)));
  return true;
}
