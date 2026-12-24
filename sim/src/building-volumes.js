// Roof heights and suspended bases are metres above the same plane as the airport layout.
const buildingGroups = [...Object.entries(buildings.airports), ['SFO', [...data.sfoLandside.garages,...sfoBoardingBridgeVolumes()]]];
function airportVolumeOpacity(camera,scale) {
  return camera ? clamp(Math.min((scale-2700)/3400,(camera.pitch-2)/15),0,1) : 0;
}
function paintBuildingVolumes(ctx, camera, width, height, scale) {
  const opacity=airportVolumeOpacity(camera,scale);
  if(!opacity)return;
  const feetPerMetre = 1 / .3048;
  const visible = [];
  const sun=sceneLight;
  for (const [airportId, group] of buildingGroups) {
    const fieldFeet = airfieldElevation(airportId);
    for (const building of group) {
      const {cx,cy,radius} = building;
      const lower = fieldFeet + building.base * feetPerMetre;
      const upper = fieldFeet + building.height * feetPerMetre;
      const reach = radius * scale + 3;
      const [x,baseY] = camera.project(cx,cy,lower);
      if (x + reach < 0 || x - reach > width || baseY + reach < 0) continue;
      const top = camera.project(cx,cy,upper);
      if (top[1] - reach > height || baseY - top[1] < .32 || reach < 1.5) continue;
      if (!camera.withinDepth(cx,cy) && !building.rings[0].some(p => camera.withinDepth(p[0],p[1]))) continue;
      visible.push({building,airportId,lower,upper,depth:camera.depth(cx,cy,lower)});
    }
  }
  // Composite narrow SFO landmarks with the terminal façades at ground depth.
  function placeLandmark(feature,type,metres) {
    if(!camera.withinDepth(feature.lon,feature.lat))return;
    const feet=airfieldElevation('SFO');
    const [x,y]=camera.project(feature.lon,feature.lat,feet);
    const [,top]=camera.project(feature.lon,feature.lat,feet+metres/.3048);
    const pad=15+12*scale/sfoMetresPerDegree;
    if(x < -pad || x > width+pad || y < -pad || top > height+pad)return;
    let depth=camera.depth(feature.lon,feature.lat,feet);
    if(type==='tower' && sfoTowerPodium)
      depth=Math.min(depth,camera.depth(sfoTowerPodium.cx,sfoTowerPodium.cy,feet)-.05);
    visible.push({feature,type,depth});
  }
  placeLandmark(data.sfoTower,'tower',data.sfoTower.heightFt*.3048);
  if(scale>=8500)for(const mast of data.sfoMasts.masts)placeLandmark(mast,'mast',mast.heightM??data.sfoMasts.schematicHeightM);
  if (!visible.length) return;
  // The camera's positive depth axis points away from the observer.
  visible.sort((a,b) => b.depth-a.depth);
  orbitAirportBatch=visible;
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.lineJoin = 'round';
  if(!nightLights)paintAirfieldShadows(ctx,camera,visible,sun,scale);
  for (const entry of visible) {
    if(entry.type==='tower'){paintSFOTower(ctx,camera,width,height,scale);continue;}
    if(entry.type==='mast'){paintSFOMasts(ctx,camera,width,height,scale,[entry.feature]);continue;}
    const {building,lower,upper,airportId}=entry;
    const terminal=building.kind==='terminal', garage=building.kind==='parking';
    const roof = new Path2D();
    const walls = [];
    for (const ring of building.rings) {
      let previous = ring[ring.length-1];
      let prevTop = camera.project(previous[0],previous[1],upper);
      let prevBase = camera.project(previous[0],previous[1],lower);
      roof.moveTo(prevTop[0],prevTop[1]);
      for (const point of ring) {
        const top = camera.project(point[0],point[1],upper);
        const bottom = camera.project(point[0],point[1],lower);
        roof.lineTo(top[0],top[1]);
        // Outward-facing boundaries project left-to-right for CCW exteriors
        // and clockwise courtyards. The other faces sit behind the roof.
        if (top[0] > prevTop[0] + .04) {
          const east = (point[0]-previous[0]) * Math.cos(building.cy*Math.PI/180);
          const north = point[1]-previous[1];
          const length = Math.hypot(east,north);
          const light = length ? Math.max(0,(sun.east*north-sun.north*east)/length) : 0;
          const shade = nightLights?(terminal?31:24):Math.round((terminal ? 37 : 30)+22*sun.ambient+48*sun.direct*light);
          const depth = camera.depth((point[0]+previous[0])/2,(point[1]+previous[1])/2,lower);
          walls.push({prevTop,top,bottom,prevBase,shade,depth});
        }
        previous=point; prevTop=top; prevBase=bottom;
      }
      roof.closePath();
    }
    walls.sort((a,b)=>b.depth-a.depth);
    for (const w of walls) {
      ctx.beginPath();
      ctx.moveTo(...w.prevBase);ctx.lineTo(...w.prevTop);ctx.lineTo(...w.top);ctx.lineTo(...w.bottom);ctx.closePath();
      ctx.fillStyle='rgb('+w.shade+','+(w.shade+3)+','+(w.shade+6)+')';
      ctx.fill();
      // Broad window and deck bands give close-up façades a sense of scale.
      if(airportId==='SFO' && (terminal || garage) && scale>32000 && Math.abs(w.top[1]-w.bottom[1])>5) {
        const levels=garage?Math.max(2,building.levels||3):1;
        const bandWidth=garage?.32/levels:.22;
        for(let level=0;level<levels;level++){
          const f=garage?(level+.34)/levels:.57;
          const dy=w.bottom[1]-w.top[1],prevDy=w.prevBase[1]-w.prevTop[1];
          ctx.beginPath();
          ctx.moveTo(w.prevBase[0],w.prevBase[1]-f*prevDy);ctx.lineTo(w.bottom[0],w.bottom[1]-f*dy);
          ctx.lineTo(w.top[0],w.bottom[1]-(f+bandWidth)*dy);
          ctx.lineTo(w.prevTop[0],w.prevBase[1]-(f+bandWidth)*prevDy);ctx.closePath();
          ctx.fillStyle=nightLights?(garage?'#222c30':'rgb('+[57+nightIntensity*100,56+nightIntensity*72,50+nightIntensity*37].map(Math.round).join(',')+')'):garage?'#262c2d':'#2d4043';ctx.fill();
        }
      }
    }
    const bridge=building.kind==='jetBridge';
    ctx.fillStyle=nightLights
      ? (bridge?'#60717a':terminal?'#3a4953':garage?'#303a41':building.kind==='hangar'?'#33414a':'#29343a')
      : (terminal?'#7e9194':bridge?'#929e9c':garage?'#545c5a':building.kind==='hangar'?'#5c686d':'#4d575b');
    ctx.fill(roof,'evenodd');
    if(airportId==='SFO')paintSFORoof(ctx,camera,roof,building,upper,scale);
    ctx.save();ctx.globalAlpha*=Math.min(.2,Math.max(0,.27-.18*sun.ambient-.18*sun.up*sun.direct));
    ctx.fillStyle='#070b0d';ctx.fill(roof,'evenodd');ctx.restore();
    ctx.lineWidth=terminal?.78:.57;
    ctx.strokeStyle=nightLights?(bridge?'#788a91':terminal?'#6f8089':'#556066'):terminal?'#abbdba':'#788688';
    ctx.stroke(roof);
  }
  ctx.restore();
}

// Project each rooftop edge along the sun vector onto the local airfield plane.
function paintAirfieldShadows(context,camera,entries,sun,scale) {
  if(camera.pitch>=87 || scale<4200 || sun.up<=0)return;
  const shade=new Path2D();
  function polygon(points) {
    shade.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)shade.lineTo(...points[i]);
    shade.closePath();
  }
  for(const entry of entries){
    const isTower=entry.type==='tower';
    if(entry.type&&!isTower)continue;
    const {building}=entry;
    const field=airfieldElevation(isTower?'SFO':entry.airportId);
    const lat=isTower?data.sfoTower.lat:building.cy;
    const height=isTower?data.sfoTower.heightFt*.3048:building.height;
    const northOffset=-sun.north*height/(sun.up*111319.49);
    const eastOffset=-sun.east*height/(sun.up*111319.49*Math.cos(lat*radians));
    if(scale*Math.hypot(eastOffset,northOffset)<1.1)continue;
    const rings=isTower?[data.sfoTower.cabRingM.map(([e,n])=>[data.sfoTower.lon+e/sfoMetresPerDegree,lat+n/111319.49])]:building.rings;
    for(const ring of rings){
      const planar=ring.map(([lon,lat])=>camera.project(lon,lat,field));
      const shifted=ring.map(([lon,lat])=>camera.project(lon+eastOffset,lat+northOffset,field));
      if(planar.length<3)continue;
      polygon(shifted);
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const p=planar[j],q=planar[i],s=shifted[i];
        // Only the edges facing back toward the sun add to the shifted outline.
        if((q[0]-p[0])*(s[1]-q[1])-(q[1]-p[1])*(s[0]-q[0])<0)
          polygon([p,q,s,shifted[j]]);
      }
    }
  }
  context.save();context.globalAlpha*=.40*sun.shadow;
  context.fillStyle='#01060a';context.fill(shade);context.restore();
}
