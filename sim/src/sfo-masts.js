// Use a simple exterior silhouette where OSM supplies a mast position only.
function paintSFOMasts(context, camera, width, height, scale, records=data.sfoMasts.masts) {
  if (!camera || camera.pitch < 7 || scale < 8500) return;
  const masts = data.sfoMasts;
  const fieldFeet = airfieldElevation('SFO');
  const opacity = Math.min(1, (scale - 8500) / 9000, (camera.pitch - 7) / 25);
  context.save();
  context.globalAlpha *= opacity;
  context.lineCap = 'round';
  for (const mast of records) {
    if (!camera.withinDepth(mast.lon,mast.lat)) continue;
    const heightFt = (mast.heightM ?? masts.schematicHeightM) / .3048;
    const [x, bottom] = camera.project(mast.lon,mast.lat,fieldFeet);
    const [, top] = camera.project(mast.lon,mast.lat,fieldFeet + heightFt);
    if (bottom - top < 1 || x < -3 || x > width + 3 || bottom < -2 || top > height + 2) continue;
    const stroke = Math.min(2.4,Math.max(.8,(bottom - top)*.038));
    context.beginPath();
    context.moveTo(x,bottom);
    context.lineTo(x,top);
    context.lineWidth = stroke + 1.4;
    context.strokeStyle = '#222a2c';
    context.stroke();
    context.lineWidth = stroke;
    context.strokeStyle = '#bec8cb';
    context.stroke();
    if (bottom-top > 6) {
      context.beginPath();
      context.moveTo(x-stroke*1.2,bottom);
      context.lineTo(x+stroke*1.2,bottom);
      context.strokeStyle = '#899194';
      context.stroke();
    }
  }
  context.restore();
}
