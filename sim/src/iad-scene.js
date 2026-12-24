// The Dulles recording uses its own noon clock and the same aircraft replay engine.
const iadLounges=iadActive?createIadLounges(iadLayout):null;
const iadMetresPerDegree=111319.49*Math.cos(iadField.lat*radians);
let iadImageryOn=true,iadLoungesOn=true,iadSelectedLounge='',iadLoungeHits=[],iadStatus='';
const iadMetres=(lon,lat,height=0)=>projectTrack(lon,lat,airfieldElevation('IAD')+height/.3048);
function clearIadLounge(){
  if(!iadSelectedLounge)return;
  iadSelectedLounge='';iadStatus='';
  $('iad-lounge-detail').hidden=true;
  for(const button of $('iad-transit').querySelectorAll('[aria-pressed]'))button.setAttribute('aria-pressed','false');
}
function focusIadLounge(id,orientation={}){
  if(!iadActive)return;
  const bus=iadLounges.positions(time).find(bus=>bus.id===id);
  if(!bus)return;
  selected='';view='surface';$('extent').value='surface';fitGround();
  iadLoungesOn=$('iad-buses').checked=true;
  iadSelectedLounge=id;useFlightView('map');
  const angle=bus.model==='plane-mate'?119:61;
  setDimension(orientation.threeD??true,false);
  setOrientation(orientation.pitch??73,orientation.yaw??((bus.bodyHeading??bus.heading)-angle),false);
  camera();
  const pixelsPerMetre=Math.min(W/32,H/23,21);
  zoom=clamp(pixelsPerMetre*iadMetresPerDegree/baseScale,minZoom(),maxZoom());
  $('iad-planemate').setAttribute('aria-pressed',String(id==='plane-mate'));
  for(const button of $('iad-services').children)button.setAttribute('aria-pressed',String(button.dataset.route===bus.route));
  draw();save();
}
function centerIadLounge(){
  if(!iadSelectedLounge)return;
  const bus=iadLounges.positions(time).find(bus=>bus.id===iadSelectedLounge);
  if(!bus)return;
  panX+=bus.lon-centerX;panY+=merc(bus.lat)-centerY;
  centerX=bus.lon;centerY=merc(bus.lat);
}
function iadLoungeHitAt(x,y){
  for(const hit of iadLoungeHits){
    const {left,top,width,height,sprite,factor}=hit;
    if(width<18 && Math.hypot(x-left-width/2,y-top-height/2)<8)return hit;
    if(x<left || y<top || x>=left+width || y>=top+height)continue;
    const col=Math.floor((x-left)/factor),row=Math.floor((y-top)/factor);
    if(sprite.ctx.getImageData(col,row,1,1).data[3]>64)return hit;
  }
  return null;
}
function pickIadLounge(x,y){
  const target=iadLoungeHitAt(x,y);
  if(!target)return false;
  focusIadLounge(target.vehicle.id);return true;
}
function drawIadLounges(c){
  iadLoungeHits=[];
  if(!iadLoungesOn || k<1800)return;
  const scale=k/iadMetresPerDegree;
  const vehicles=iadLounges.positions(time);
  if(cam)vehicles.sort((a,b)=>cam.depth(b.lon,b.lat)-cam.depth(a.lon,a.lat));
  for(const vehicle of vehicles){
    const chosen=vehicle.id===iadSelectedLounge;
    if(cam && !cam.withinDepth(vehicle.lon,vehicle.lat))continue;
    const [x,y]=iadMetres(vehicle.lon,vehicle.lat,3);
    if(!inView(x,y,18*scale))continue;
    const image=paintIadLounge(c,vehicle,iadMetres,scale,chosen);
    iadLoungeHits.unshift({...image,vehicle});
    if(chosen){
      const parked=vehicle.state==='Parked';
      const label=vehicle.name+(parked?' · illustrative':' · simulated');
      const labelY=Math.max(11,image.top-14);
      c.save();c.font='600 11px Geist,system-ui,sans-serif';c.textBaseline='middle';
      const width=c.measureText(label).width+14;
      c.fillStyle='#111e25eb';c.beginPath();c.roundRect(x-width/2,labelY-9,width,18,5);c.fill();
      c.textAlign='center';c.fillStyle='#bee7f0';c.fillText(label,x,labelY);c.restore();
      const state=parked?'Parked · International Arrivals apron':vehicle.state==='Docked'?'Docked at '+vehicle.from:'To '+vehicle.to+' · '+Math.round(vehicle.speed)+' kt';
      if(state!==iadStatus){
        $('iad-lounge-detail').hidden=false;$('iad-lounge-name').textContent=vehicle.name;
        $('iad-lounge-state').textContent=state;iadStatus=state;
      }
    }
  }
}

function paintIadGround(c,mapFrame){
  if(iadImageryOn){
    c.save();
    c.globalAlpha=nightLights?.58:.93;
    for(const [i,layer] of data.iad.imagery.entries()){
      const [w,s,e,n]=layer.bounds,[x,y]=mapFrame.xy(w,n),[right,bottom]=mapFrame.xy(e,s);
      if(right<0 || bottom<0 || x>mapFrame.width || y>mapFrame.height)continue;
      c.drawImage(iadImages[i],x,y,right-x,bottom-y);
    }
    c.restore();
  }
  if(!showRoads || k<4000)return;
  c.save();c.lineJoin='round';c.lineCap='round';c.beginPath();
  for(const road of iadLayout.features){
    if(road.kind!=='road')continue;
    for(const ring of road.rings)ring.forEach(([lon,lat],i)=>{
      const [x,y]=mapFrame.xy(lon,lat);
      if(i)c.lineTo(x,y);else c.moveTo(x,y);
    });
  }
  c.strokeStyle='#384348';c.lineWidth=Math.max(1,4*k/iadMetresPerDegree);c.stroke();
  c.strokeStyle='#657066';c.lineWidth=Math.max(.4,k/iadMetresPerDegree);c.stroke();c.restore();
}

function paintIadLandmarks(c){
  if(!showBuildings || k<2000)return;
  const project=iadMetres;
  project.pixelsPerMetre=k/iadMetresPerDegree;project.pitch=cam?.pitch??0;project.yaw=cam?.yaw??0;
  project.width=W;project.height=H;
  project.depth=(lon,lat,height=0)=>cam?.depth(lon,lat,airfieldElevation('IAD')+height/.3048)??0;
  project.withinDepth=(lon,lat)=>cam?.withinDepth(lon,lat)??true;
  paintIadStructures(c,iadLayout,project);
  if(!showLabels)return;
  const used=[];
  c.save();c.font='600 11px Geist,system-ui,sans-serif';c.textBaseline='middle';
  for(const landmark of iadLayout.landmarks){
    if(!project.withinDepth(landmark.lon,landmark.lat))continue;
    const [x,y]=project(landmark.lon,landmark.lat,landmark.heightM??15);
    if(!inView(x,y,-8))continue;
    const label=landmark.name,w=c.measureText(label).width+12,left=x+5,top=y-21;
    if(left+w>W-7 || top<12 || used.some(r=>left<r[2]+4 && left+w>r[0] && top<r[3]+3 && top+16>r[1]))continue;
    used.push([left,top,left+w,top+16]);c.fillStyle='#152022e5';c.beginPath();c.roundRect(left,top,w,16,3);c.fill();
    c.fillStyle='#d4dfdc';c.fillText(label,left+6,top+8);
  }
  c.restore();
}
function setupIadInterface(){
  root.dataset.region='iad';
  root.setAttribute('aria-label','Washington Dulles airspace replay');
  document.title='Washington Dulles · OpenFlightPath';
  $('region-name').textContent='Washington Dulles';$('local-window').textContent='Noon–3 pm EST';
  $('clock-zone').textContent='PM EST';$('map').setAttribute('aria-label','Recorded Dulles aircraft and ground vehicles, with simulated mobile lounges');
  $('operator-activity').querySelector('.flight-meta').textContent='Dulles area';
  $('iad-credit').hidden=$('iad-sources').hidden=$('iad-layers').hidden=$('iad-transit').hidden=false;
  $('layers').hidden=true;
  const download=root.querySelector('.at-nav a[download]');
  download.href='data/build/iad-traffic.json.gz';
  download.setAttribute('aria-label','Download Dulles recorded traffic data');
  $('coverage').textContent='Dulles aircraft within 30 nautical miles and surface targets at the airfield, recorded December 13, 2026 from noon to 3 pm EST.';
  $('ground-method').textContent=data.surfaceNote;
  $('extent').replaceChildren(new Option('Airfield overview','surface'),new Option('Airport approaches','airport'));
  cityViews.clear();
  const preset=(key,name,id,span,pitch,yaw)=>{
    const place=iadLayout.landmarks.find(l=>l.id===id);
    if(!place)return;
    cityViews.set(key,{...place,name,area:iadField.name,airport:'IAD',span,pitch,yaw});
    $('extent').append(new Option(name,key));
  };
  preset('iad-terminal','Main terminal','main',.012,59,158);
  preset('iad-ab','Concourses A and B','a',.022,54,17);
  preset('iad-cd','Concourses C and D','d',.022,55,17);
  preset('iad-e','Concourse E','e',.012,52,22);
  preset('iad-tower','Control tower','tower',.0052,72,42);
  const buttons=$('iad-services');
  for(const route of iadLounges.routes){
    const button=$('route-action').content.firstElementChild.cloneNode(true);button.textContent=route.name;
    button.title='Follow a simulated mobile lounge on '+route.name;
    button.setAttribute('aria-pressed','false');button.dataset.route=route.name;
    button.addEventListener('click',()=>{
      const services=iadLounges.positions(time).filter(v=>v.route===route.name || v.routeId===route.id);
      const bus=services.find(v=>v.state==='In transit') || services[0];
      if(bus)focusIadLounge(bus.id);
    });
    buttons.append(button);
  }
  $('iad-planemate').addEventListener('click',()=>focusIadLounge('plane-mate'));
  $('iad-aerial').addEventListener('change',()=>{iadImageryOn=$('iad-aerial').checked;$('iad-credit').hidden=!iadImageryOn;draw();});
  $('iad-buses').addEventListener('change',()=>{iadLoungesOn=$('iad-buses').checked;if(!iadLoungesOn)clearIadLounge();draw();});
}
