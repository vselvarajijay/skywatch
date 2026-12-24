// Orthographic local map plane. Pitch is measured from overhead; at 90°
// forward/backward displacement has no vertical screen component.
function make3DView(width,height,scale,centerLon,centerMercNorth,pitchDeg,yawDeg,referenceFt=0) {
  const rad=Math.PI/180;
  const pitch=Math.max(0,Math.min(90,Number(pitchDeg)||0));
  const yaw=((Number(yawDeg)||0)%360+360)%360;
  const sideOn=pitch===90;
  const sp=sideOn?1:Math.sin(pitch*rad),cp=sideOn?0:Math.cos(pitch*rad);
  const sy=Math.sin(yaw*rad),cy=Math.cos(yaw*rad);
  const blend=Math.max(0,(pitch-75)/15);
  const profileMix=blend*blend*(3-2*blend);
  const midX=width/2,pivotY=height*(.5+.2*profileMix);
  const localLat=Math.atan(Math.sinh(centerMercNorth*rad))/rad;
  const metersPerDegree=111319.49079327358;
  const pixelsPerFoot=scale*.3048/(metersPerDegree*Math.cos(localLat*rad));

  const midY=pivotY+sp*referenceFt*pixelsPerFoot;

  // A finite geographic strip comes into view as the camera approaches
  // horizontal. This avoids projecting the whole globe onto the airport.
  const clipDepth=profileMix>0 ? 2.5*height/profileMix : Infinity;
  function withinDepth(lon,lat) {
    if(profileMix===0)return true;
    return Math.abs(scale*(sy*(lon-centerLon)+cy*(merc(lat)-centerMercNorth)))<=clipDepth;
  }
  function project(lon,lat,altFt=0) {
    const east=(lon-centerLon)*scale,north=(merc(lat)-centerMercNorth)*scale;
    const up=(Number.isFinite(altFt)?altFt:0)*.3048*scale/(metersPerDegree*Math.cos(lat*rad));
    return [midX+cy*east-sy*north,midY-cp*(sy*east+cy*north)-sp*up];
  }
  function planarDelta(dx,forward) {
    return [(cy*dx+sy*forward)/scale,(-sy*dx+cy*forward)/scale];
  }
  function groundDelta(dx,dy) {
    // Near the horizon, a vertical drag cannot identify a point on the
    // ground. Fade that movement out; horizontal pan stays exact at 90°.
    const minCos=.18;
    const forward=cp>=minCos ? -dy/cp : -dy*cp/(minCos*minCos);
    return planarDelta(dx,forward);
  }
  function inverse(sx,syScreen) {
    if(sideOn)return null;
    const forward=(midY-syScreen)/cp;
    if(Math.abs(forward)>clipDepth)return null;
    const [dx,dy]=planarDelta(sx-midX,forward);
    return [centerLon+dx,Math.atan(Math.sinh((centerMercNorth+dy)*rad))/rad];
  }
  function headingDegrees(trueBearing) {
    const bearing=(trueBearing-yaw)*rad;
    return Math.atan2(Math.sin(bearing),Math.cos(bearing)*cp)/rad;
  }
  function depth(lon,lat,altFt=0) {
    const east=(lon-centerLon)*scale,north=(merc(lat)-centerMercNorth)*scale;
    const up=altFt*.3048*scale/(metersPerDegree*Math.cos(lat*rad));
    return (sy*east+cy*north)*sp-up*cp;
  }

  // Each horizontal layer intersects the viewport at a different distance
  // along the sightline. Use that layer's footprint for both culling and paint.
  function planeFrame(heightFt=0,latitude=localLat) {
    const y=midY-sp*heightFt*.3048*scale/(metersPerDegree*Math.cos(latitude*rad));
    const near=sideOn?0:Math.max(-clipDepth,(y-height)/cp);
    const far=sideOn?0:Math.min(clipDepth,y/cp);
    const span=Math.max(0,far-near),middle=near+span/2;
    const w=Math.ceil(Math.abs(cy)*width+Math.abs(sy)*span)+4;
    const h=Math.ceil(Math.abs(sy)*width+Math.abs(cy)*span)+4;
    return {width:w,height:h,top:Math.max(0,y-cp*far),bottom:Math.min(height,y-cp*near),
      screenY:y-cp*middle,
      xy:(lon,lat)=>[w/2+(lon-centerLon)*scale-sy*middle,h/2-(merc(lat)-centerMercNorth)*scale+cy*middle]};
  }
  const source=planeFrame();

  function drawGround(ctx,dpr,paint,surfaceFt=0) {
    ctx.save();
    try {
      ctx.setTransform(dpr,0,0,dpr,0,0);
      if(profileMix>0){
        const horizon=Math.max(0,Math.min(height,midY-sp*surfaceFt*pixelsPerFoot));
        const sky=ctx.createLinearGradient(0,0,0,horizon);
        const horizonGlow=Math.round(8+16*sceneLight.ambient+14*Math.max(0,sy*sceneLight.east+cy*sceneLight.north)*sceneLight.direct);
        sky.addColorStop(0,nightLights?'#060b12':'#101315');sky.addColorStop(.70,nightLights?'#101722':'#1a1e21');
        sky.addColorStop(1,nightLights?'#232c36':'rgb('+(34+horizonGlow)+','+(38+horizonGlow)+','+(40+horizonGlow)+')');
        ctx.fillStyle=sky;ctx.fillRect(0,0,width,horizon+1);
        const below=ctx.createLinearGradient(0,horizon,0,height);
        below.addColorStop(0,'#161719');below.addColorStop(1,'#0c0d0e');
        ctx.fillStyle=below;ctx.fillRect(0,horizon,width,height-horizon);
      }
      drawPlane(ctx,dpr,paint);
    } finally {ctx.restore();}
  }
  function drawPlane(ctx,dpr,paint,heightFt=0,latitude=localLat) {
    if(sideOn)return;
    const frame=heightFt?planeFrame(heightFt,latitude):source;
    if(frame.bottom<=frame.top)return;
    ctx.save();
    try {
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.beginPath();ctx.rect(0,frame.top,width,frame.bottom-frame.top);ctx.clip();
      ctx.translate(midX,frame.screenY);ctx.transform(cy,-cp*sy,sy,cp*cy,0,0);ctx.translate(-frame.width/2,-frame.height/2);
      paint(ctx,frame);
    } finally {ctx.restore();}
  }
  function drawGuide(ctx) {
    paintGroundGuide(ctx,width,height,scale,localLat);
    if(pitch<86)return;
    ctx.save();
    const fade=(pitch-86)/4;
    ctx.globalAlpha=fade;
    ctx.font='10px ui-monospace,monospace';ctx.textBaseline='bottom';ctx.textAlign='left';
    const needed=65/(pixelsPerFoot*sp);
    const order=10**Math.floor(Math.log10(needed));
    const step=[1,2,5,10].find(n=>n*order>=needed)*order;
    // At the horizon the ground is a line, so altitude becomes the chart's
    // vertical axis. Its tick spacing uses true scale at the camera center.
    for(let ft=0;ft<=Math.min(60000,(midY-25)/(pixelsPerFoot*sp));ft+=step){
      const y=midY-ft*pixelsPerFoot*sp;
      ctx.strokeStyle=ft?'#9194974d':'#bcbcbcaa';
      ctx.setLineDash(ft?[2,7]:[]);ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke();
      ctx.fillStyle=ft?'#a8aaab':'#d6d7d4';ctx.fillText(ft.toLocaleString('en-US')+' ft',12,y-3);
    }
    ctx.restore();
  }
  return {project,groundXY:(lon,lat)=>project(lon,lat,0),inverse,groundDelta,headingDegrees,
    depth,withinDepth,drawGround,drawPlane,drawGuide,planeFrame,source,pitch,yaw,referenceFt,clipDepth,pivotY,groundCenterY:midY};
}
