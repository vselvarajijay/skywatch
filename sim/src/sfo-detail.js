// Terminal-loop roads and the AirTrain guideway in the local Mercator plane.
const sfoField = airports.get('SFO');
const sfoMetresPerDegree = 111319.49*Math.cos(sfoField.lat*radians);
const sfoNorth = merc(sfoField.lat);
function sfoPath(lines,close=false) {
  const path = new Path2D();
  for (const line of lines) {
    for (let i=0;i<line.length;i++) {
      const [lon,lat]=line[i], x=lon-sfoField.lon, y=sfoNorth-merc(lat);
      if(i===0) path.moveTo(x,y); else path.lineTo(x,y);
    }
    if(close) path.closePath();
  }
  return path;
}
const sfoRoadPlanes = [...new Set(data.sfoLandside.roads.map(road=>road.level))].sort((a,b)=>a-b)
  .map(level=>sfoPath(data.sfoLandside.roads.filter(road=>road.level===level).map(road=>road.line)));
const sfoRailPath = sfoPath(data.sfoLandside.airtrain);
const sfoGaragePlan = sfoPath(data.sfoLandside.garages.flatMap(garage=>garage.rings),true);

function paintSFOLandside(context,project,scale) {
  if(scale<6500)return;
  const [ox,oy]=project(sfoField.lon,sfoField.lat);
  const m=1/sfoMetresPerDegree;
  context.save();
  context.translate(ox,oy);context.scale(scale,scale);
  context.globalAlpha=Math.min(1,(scale-6500)/7000);
  context.lineJoin='round';context.lineCap='round';
  if(showRoads)for(const path of sfoRoadPlanes) {
    context.strokeStyle='#373c3b';context.lineWidth=9*m;context.stroke(path);
    context.strokeStyle='#1f2524';context.lineWidth=7*m;context.stroke(path);
    if(scale>34000) {
      context.strokeStyle='#62665f';context.lineWidth=.25*m;context.setLineDash([3*m,5*m]);
      context.stroke(path);context.setLineDash([]);
    }
  }
  if(showBuildings){
    context.fillStyle='#353a3b';context.fill(sfoGaragePlan,'evenodd');
    context.strokeStyle='#787d7d';context.lineWidth=Math.max(.25/scale,.45*m);context.stroke(sfoGaragePlan);
  }
  context.strokeStyle='#293133';context.lineWidth=3.7*m;context.stroke(sfoRailPath);
  context.strokeStyle='#899392';context.lineWidth=.9*m;context.stroke(sfoRailPath);
  context.restore();
}

function focusSFOFeature(point,kind,options={}) {
  cancelAirportFlight();
  if(!W||!H)return;
  airport=sfoField;view='surface';airportMenu.value='SFO';$('extent').value='surface';
  selected='';fitGround();
  focusedGate=kind==='gate' ? point.ref : '';
  const tower=kind==='tower';
  camera();
  panX=point.lon-centerX; panY=merc(point.lat)-centerY;
  // Frame the architecture in metres so a phone still has room to orbit.
  const target = Math.min(W/(W<580?230:480),H/215)*sfoMetresPerDegree;
  zoom=clamp(target/baseScale,minZoom(),maxZoom());
  if(tower) {
    showBuildings=true;$('buildings').checked=true;
    setDimension(true,false);
    setOrientation(options.pitch??70,options.yaw??84,false);
  }else if(is3D) {
    setOrientation(48,yaw,false);
  }
  lastUiTime=-1;draw();
}

let towerLabelBox=null;
function paintSFOTowerLabel(context,camera,width,height,scale) {
  towerLabelBox=null;
  const tower=data.sfoTower;
  // A field spanning about 150 screen pixels has room for a landmark label.
  if(scale<3500 || !showBuildings || (camera&&!camera.withinDepth(tower.lon,tower.lat)))return;
  const field=airfieldElevation('SFO');
  const [x,y]=camera?camera.project(tower.lon,tower.lat,field+tower.heightFt):flatXY(tower.lon,tower.lat);
  if(x<5||y<8||x>width-5||y>height-8)return;
  const scaleM=scale/sfoMetresPerDegree;
  const tiny=scaleM*16<7 || !is3D || camera?.pitch<3;
  context.save();
  context.font='600 11px Geist,system-ui,sans-serif';context.textBaseline='middle';
  const text='Control tower', w=Math.ceil(context.measureText(text).width)+14,h=19;
  const gap=Math.max(15,Math.min(30,scaleM*7));
  const leftward=x-gap-w>5 && (tiny || x+gap+w>width-6);
  const left=clamp(leftward?x-gap-w:x+gap,4,width-w-4);
  const top=y>48?y-h-(tiny?18:9):y+10;
  towerLabelBox=[left-3,top-3,left+w+3,top+h+3];
  registerOrbitLabel(towerLabelBox,tower.lon,tower.lat,field+tower.heightFt,'landmark','tower');
  if(tiny)registerOrbitLabel([x-4,y-4,x+4,y+4],tower.lon,tower.lat,field+tower.heightFt,'landmark','tower');
  const edge=leftward?left+w:left;
  context.strokeStyle='#88c6ea';context.lineWidth=1;
  context.beginPath();context.moveTo(x,y);context.lineTo(edge+(leftward?4:-4),top+h/2);context.lineTo(edge,top+h/2);context.stroke();
  if(tiny){
    context.beginPath();context.arc(x,y,3.3,0,Math.PI*2);
    context.fillStyle='#92d9ff';context.fill();context.strokeStyle='#122836';context.lineWidth=1.5;context.stroke();
  }
  context.beginPath();context.roundRect(left,top,w,h,4);
  context.fillStyle='#102737f5';context.fill();context.strokeStyle='#5887a1';context.lineWidth=.8;context.stroke();
  context.fillStyle='#c8ebff';context.textAlign='left';context.fillText(text,left+7,top+h/2+.5);
  context.restore();
}

// Keep historical aerial detail on the roofs so the recorded traffic remains distinct.
const sfoRoofExtent = data.sfoRoof.bbox;
const sfoRoofPattern = back.createPattern(sfoRoofImage,'no-repeat');
const sfoRoofPlan = sfoPath([...buildings.airports.SFO.filter(b=>b.kind==='terminal'),...data.sfoLandside.garages]
  .flatMap(building=>building.rings),true);
// Suppress the flat detail only when its extruded surface has enough projected
// height and opacity to carry the detail on its own.
function sfoPlanDetailOpacity(scale,thicknessMetres) {
  if(!is3D || !showBuildings || !cam)return 1;
  const wallPixels=scale*thicknessMetres*Math.sin(cam.pitch*radians)/sfoMetresPerDegree;
  const resolved=clamp((wallPixels-.32)/.5,0,1);
  return 1-resolved*airportVolumeOpacity(cam,scale);
}
function paintSFORoof(context,camera,roof,building,height,scale) {
  if(scale<17000 || camera.pitch>87 || !['parking','terminal'].includes(building.kind))return;
  const [west,south,east,north]=sfoRoofExtent;
  if(building.cx<west || building.cx>east || building.cy<south || building.cy>north)return;
  const nw=camera.project(west,north,height), ne=camera.project(east,north,height), sw=camera.project(west,south,height);
  const w=sfoRoofImage.width,h=sfoRoofImage.height;
  sfoRoofPattern.setTransform(new DOMMatrix([(ne[0]-nw[0])/w,(ne[1]-nw[1])/w,
    (sw[0]-nw[0])/h,(sw[1]-nw[1])/h,nw[0],nw[1]]));
  context.save();
  context.globalAlpha*=(nightLights?.38:1)*Math.min(.88,(scale-17000)/30000);
  context.fillStyle=sfoRoofPattern;context.fill(roof,'evenodd');
  context.restore();
}
function paintSFOOverheadRoofs(context,frame,scale) {
  const opacity=sfoPlanDetailOpacity(scale,12);
  if(scale<17000 || opacity<=0)return;
  const [ox,oy]=frame.xy(sfoField.lon,sfoField.lat);
  const [west,south,east,north]=sfoRoofExtent;
  context.save();
  context.translate(ox,oy);context.scale(scale,scale);
  context.clip(sfoRoofPlan,'evenodd');
  context.globalAlpha*=opacity*(nightLights?.38:1)*Math.min(.85,(scale-17000)/30000);
  context.drawImage(sfoRoofImage,west-sfoField.lon,sfoNorth-merc(north),east-west,merc(north)-merc(south));
  context.restore();
}
