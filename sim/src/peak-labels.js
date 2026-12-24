// GNIS locates the summit; its plotted height comes from the same DEM as the surrounding ridge.
function paintPeakLabels(context, camera, width, height, scale) {
  const summit = cityViews.get(view)?.summit;
  if (camera.pitch < 28 || camera.pitch > 81 || scale < 350 || (scale > 12500 && !summit)) return;
  const occupied = [[0,0,165,46],[width-52,height/2-65,width,height/2+65]];
  const limit = width < 550 ? 1 : 3;
  let count = 0;
  context.save();
  context.font = '500 10px Geist,system-ui,sans-serif';
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  context.lineJoin = 'round';
  for (const peak of data.peaks) {
    if (summit && peak.name !== summit) continue;
    if (!camera.withinDepth(peak.lon,peak.lat)) continue;
    const metres = landformElevation(peak.lon,peak.lat);
    if (metres === null || metres < 150) continue;
    const [x,y] = camera.project(peak.lon,peak.lat,metres/.3048);
    const label = summit ? peak.name+' · ≈'+(10*Math.round(metres/.3048/10)).toLocaleString('en-US')+' ft' : peak.name;
    const labelWidth = context.measureText(label).width;
    const rect = [x-4,y-8,x+labelWidth+11,y+8];
    if (rect[0]<12 || rect[1]<12 || rect[2]>width-12 || rect[3]>height-28) continue;
    if (occupied.some(([l,t,r,b]) => l<rect[2] && r>rect[0] && t<rect[3] && b>rect[1])) continue;
    context.strokeStyle = '#171b1b';
    context.lineWidth = 2.7;
    context.strokeText(label,x+7,y);
    context.fillStyle = '#b5c2bd';
    context.fillText(label,x+7,y);
    context.beginPath(); context.moveTo(x-3,y+2); context.lineTo(x,y-2.5); context.lineTo(x+3,y+2); context.closePath();
    context.fillStyle='#2b3232'; context.fill(); context.strokeStyle='#a4b3aa'; context.lineWidth=.85; context.stroke();
    occupied.push(rect);
    registerOrbitLabel(rect,peak.lon,peak.lat,metres/.3048,'landmark',peak.name);
    if (++count === limit) break;
  }
  context.restore();
}
