// Terminal features use airport-local Mercator geometry for cheap scale changes.
const sfoApron = data.sfoApron;
const apronOrigin = {lon:-122.385,lat:37.617};
const apronNorth = merc(apronOrigin.lat);
function sfoApronPaths(records) {
  const path = new Path2D();
  for (const record of records) {
    record.line.forEach(([lon,lat],i)=>{
      const x=lon-apronOrigin.lon,y=apronNorth-merc(lat);
      if (i===0) path.moveTo(x,y);
      else path.lineTo(x,y);
    });
  }
  return path;
}
const sfoStandPath=sfoApronPaths(sfoApron.stands);
const sfoBridgePath=sfoApronPaths(sfoApron.bridges);
function sfoBoardingBridgeVolumes() {
  return sfoApron.bridges.map(bridge=>{
    const lons=bridge.roof.map(p=>p[0]), lats=bridge.roof.map(p=>p[1]);
    const lo=Math.min(...lons), hi=Math.max(...lons), bottom=Math.min(...lats), top=Math.max(...lats);
    const cy=(bottom+top)/2;
    return {
      kind:'jetBridge',cx:(lo+hi)/2,cy,base:3.5,height:6.2,rings:[bridge.roof],
      radius:Math.hypot(hi-lo,(top-bottom)/Math.cos(cy*Math.PI/180))/2
    };
  });
}

function paintSFOApron(ctx,frame,scale) {
  if(scale<=6000)return;
  const opacity=clamp((scale-8500)/20500,0,1);
  const [x,y]=frame.xy(apronOrigin.lon,apronOrigin.lat);
  const airportExtent=.019*scale;
  if (x+airportExtent<0 || y+airportExtent<0 ||
      x-airportExtent>frame.width || y-airportExtent>frame.height) return;
  ctx.save();
  ctx.translate(x,y);ctx.scale(scale,scale);
  ctx.globalAlpha=opacity;ctx.lineCap='round';ctx.lineJoin='round';
  // Painted stand lead-in lines in subdued yellow; dimensions are illustrative.
  ctx.lineWidth=Math.max(.45,Math.min(1.2,scale*.000005))/scale;
  ctx.strokeStyle='#b6a875';ctx.stroke(sfoStandPath);
  const bridgeOpacity=sfoPlanDetailOpacity(scale,2.7)*clamp((scale-6000)/11000,0,1);
  if(bridgeOpacity>0){
    ctx.save();ctx.globalAlpha=bridgeOpacity;
    const physicalScale=scale/sfoMetresPerDegree;
    ctx.strokeStyle='#262c30';ctx.lineWidth=Math.max(1,physicalScale*3.6+.6)/scale;
    ctx.stroke(sfoBridgePath);
    ctx.strokeStyle=nightLights?'#75868f':'#828789';ctx.lineWidth=Math.max(.65,physicalScale*2.8)/scale;
    ctx.stroke(sfoBridgePath);ctx.restore();
  }
  if (scale>=42000) {
    for (const stop of sfoApron.stops) {
      ctx.beginPath();ctx.arc(stop.point[0]-apronOrigin.lon,apronNorth-merc(stop.point[1]),1.4/scale,0,Math.PI*2);
      ctx.strokeStyle='#c4b380';ctx.lineWidth=.8/scale;ctx.stroke();
    }
  }
  ctx.restore();
}

// Draw gate references after oblique projection so labels stay horizontal.
function paintSFOGateLabels(ctx,camera,width,height,scale) {
  if (scale<12500) return;
  const focus=typeof focusedGate==='string'?focusedGate:'';
  const highTilt=camera?.pitch>=78;
  if (highTilt && !focus) return;
  const center = camera ? camera.project(apronOrigin.lon,apronOrigin.lat,airfieldElevation('SFO')) :
    flatXY(apronOrigin.lon,apronOrigin.lat);
  const extent=scale*.025+30;
  if (center[0]+extent<0 || center[0]-extent>width || center[1]+extent<0 || center[1]-extent>height) return;
  const groupLabels=scale<37000;
  const source=groupLabels?sfoApron.groups:sfoApron.gates;
  const chosen=focus && sfoApron.gates.find(g=>g.ref===focus);
  const labels=highTilt?[chosen].filter(Boolean):chosen?[chosen,...source.filter(g=>g!==chosen)]:source;
  // Wide separation keeps gate numbers subordinate to flight and apron activity.
  const occupied=[[0,0,164,49],[width-52,height/2-64,width,height/2+64],[0,height-43,133,height]];
  if(towerLabelBox)occupied.push(towerLabelBox);
  ctx.save();ctx.textBaseline='middle';ctx.textAlign='center';ctx.lineJoin='round';
  for (const label of labels) {
    if (camera && !camera.withinDepth(label.lon,label.lat)) continue;
    const spotlight=label===chosen;
    const name=groupLabels && !spotlight?label.ref+' gates':label.ref;
    const z=airfieldElevation('SFO')+(camera?20:0);
    const [anchorX,anchorY]=camera?camera.project(label.lon,label.lat,z):flatXY(label.lon,label.lat);
    if (anchorX<0 || anchorX>width || anchorY<0 || anchorY>height) continue;
    const pad=spotlight?15:9, h=spotlight?18:14;
    ctx.font=(spotlight?'600 11px':groupLabels?'550 10px':'500 9px')+' ui-monospace,monospace';
    const w=ctx.measureText(name).width+pad;
    const x=Math.round(anchorX-w/2)+.5, y=Math.round(anchorY-h-3)+.5;
    const bounds=[x,y,x+w,y+h];
    if (x<2 || y<3 || x+w>width-2 || y+h>height-2) continue;
    if (occupied.some(r=>x<r[2] && x+w>r[0] && y<r[3] && y+h>r[1])) continue;
    const gap=spotlight?1:groupLabels?12:scale>90000?5:13;
    occupied.push([x-gap,y-3,x+w+gap,y+h+3]);
    registerOrbitLabel(bounds,label.lon,label.lat,z,'landmark',name);
    ctx.fillStyle=spotlight?'#18201e':groupLabels?'#1c1f20ed':'#1c2022e8';
    ctx.beginPath();ctx.roundRect(x,y,w,h,3);ctx.fill();
    if (spotlight) {
      ctx.strokeStyle='#a3c2b6';ctx.lineWidth=1;ctx.stroke();
      ctx.beginPath();ctx.moveTo(anchorX,y+h);ctx.lineTo(anchorX,anchorY+1);ctx.stroke();
    }
    ctx.fillStyle=spotlight?'#d9ede6':groupLabels?'#c9d0cd':'#b7bfbd';
    ctx.fillText(name,x+w/2,y+h/2+.5);
  }
  ctx.restore();
}
