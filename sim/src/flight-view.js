// The aircraft camera shares the replay clock and flight selection with the map.
const flightWorld=$('flight-world'), flightInk=flightWorld.getContext('2d');
const cameraPicker=$('camera-mode'), cameraButtons=[...$('camera-options').querySelectorAll('button')];
let flightViewMode='map',flightSceneKey='',flightContacts=[],flightHudKey='',pressedFlightContact=null;
function useFlightView(mode){
  if(mode===flightViewMode)return;
  flightViewMode=mode;
  const onboard=mode!=='map';
  resetFlightLook(false);
  if(!onboard)setFlightImmersive(false);
  if(onboard)root.dataset.flightCamera=mode;else delete root.dataset.flightCamera;
  cockpitPanel.hidden=mode!=='cockpit';cockpitLayoutKey='';
  flightWorld.hidden=$('flight-hud').hidden=!onboard;
  if(onboard)canvas.setAttribute('aria-hidden','true');else canvas.removeAttribute('aria-hidden');
  cameraPicker.value=mode;
  for(const button of cameraButtons)button.setAttribute('aria-pressed',String(button.dataset.camera===mode));
  flightSceneKey='';flightHudKey='';flightContacts=[];pressedFlightContact=null;baseKey='';lastUiTime=-1;
}
function changeFlightView(mode){
  if(mode==='cockpit' || mode==='chase'){
    if(!selected)return;
    const local=trafficPositionsAt(time,false,selected).get(selected);
    const reports=adjacentFollowReports(selected,time);
    const point=selectedFlightAt(time,local) || followReportPoint(reports.before || reports.after);
    if(!canFollowAircraft(point) || !startAircraftFollow(point))return;
    resetMapOrbit();
  }else if(mode!=='map')return;
  useFlightView(mode);draw();save();
}
cameraPicker.addEventListener('change',()=>changeFlightView(cameraPicker.value));
for(const button of cameraButtons)button.addEventListener('click',()=>{
  changeFlightView(button.dataset.camera);
  if(flightViewMode!=='map' && matchMedia('(max-width:1049px)').matches)
    flightWorld.scrollIntoView({block:'center',behavior:'instant'});
});
document.addEventListener('keydown',event=>{
  if(flightViewMode==='map' || event.key!=='Escape' || event.defaultPrevented ||
     root.querySelector('dialog[open]') || event.target.closest?.('input,select,textarea'))return;
  if(flightImmersive){setFlightImmersive(false);return;}
  changeFlightView('map');
});
function flightContactAt(event){
  const rect=flightWorld.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
  if(flightViewMode==='cockpit' && cockpitInstrumentsCover(x,y))return null;
  const label=flightContacts.find(c=>c.labelBounds && x>=c.labelBounds[0] && x<=c.labelBounds[2] &&
    y>=c.labelBounds[1] && y<=c.labelBounds[3]);
  return label || flightContacts.find(c=>!c.subject && Math.hypot(x-c.x,y-c.y)<=Math.max(event.pointerType==='touch'?13:7,c.radius));
}
flightWorld.addEventListener('pointerdown',event=>{
  if(event.button===0)pressedFlightContact={contact:flightContactAt(event),x:event.clientX,y:event.clientY};
});
flightWorld.addEventListener('pointercancel',()=>{pressedFlightContact=null;});
flightWorld.addEventListener('click',event=>{
  const down=pressedFlightContact;pressedFlightContact=null;
  if(flightLookDrag?.moved || (down && Math.hypot(event.clientX-down.x,event.clientY-down.y)>8))return;
  const contact=down?down.contact:flightContactAt(event);
  if(contact){selectTraffic(contact.point);lastUiTime=-1;draw();save();}
});

function paintWindshield(c,w,h,helicopter){
  c.save();
  const cowlTop=h*(helicopter?.90:.925),brow=new Path2D();
  brow.moveTo(0,h*.985);
  brow.bezierCurveTo(w*.18,h*.975,w*.24,cowlTop,w*.36,cowlTop);
  brow.lineTo(w*.64,cowlTop);brow.bezierCurveTo(w*.76,cowlTop,w*.82,h*.975,w,h*.985);
  const cowl=new Path2D(brow);cowl.lineTo(w,h);cowl.lineTo(0,h);cowl.closePath();
  const frame=c.createLinearGradient(0,cowlTop,0,h);
  frame.addColorStop(0,'#22272a');frame.addColorStop(.25,'#121517');frame.addColorStop(1,'#07090a');
  c.fillStyle=frame;c.fill(cowl);c.strokeStyle='#8d999c70';c.lineWidth=1.2;c.stroke(brow);
  paintFlightFrame(c,w,h);
  c.restore();
}
// Side posts with a lit inner edge and faint reflections on the glass.
function paintFlightFrame(c,w,h){
  for(const sign of [1,-1]){
    c.save();if(sign<0){c.translate(w,0);c.scale(-1,1);}
    const post=new Path2D();
    post.moveTo(0,0);post.lineTo(w*.052,0);post.bezierCurveTo(w*.030,h*.10,w*.014,h*.36,w*.010,h);post.lineTo(0,h);post.closePath();
    const metal=c.createLinearGradient(0,0,w*.05,0);metal.addColorStop(0,'#0b0d0f');metal.addColorStop(.75,'#1b2023');metal.addColorStop(1,'#343c40');
    c.fillStyle=metal;c.fill(post);
    c.beginPath();c.moveTo(w*.052,0);c.bezierCurveTo(w*.030,h*.10,w*.014,h*.36,w*.010,h);c.strokeStyle='#a9b7bb5c';c.lineWidth=1.2;c.stroke();
    const sheen=c.createLinearGradient(w*.02,0,w*.24,h*.5);sheen.addColorStop(0,'#ffffff14');sheen.addColorStop(.5,'#ffffff05');sheen.addColorStop(1,'#ffffff00');
    c.fillStyle=sheen;c.beginPath();c.moveTo(w*.06,0);c.lineTo(w*.20,0);c.lineTo(w*.05,h*.66);c.lineTo(w*.016,h*.66);c.closePath();c.fill();
    c.restore();
  }
}

function renderFlightView(point,regional){
  const fix=point || aircraftFollow.fix;
  // During a recording gap the last known pose remains fixed. The instruments
  // identify the gap and the existing report button seeks to a recorded fix.
  const gap=aircraftFollowWaiting(),reports=aircraftFollow.reports;
  const referenceTime=gap ? (reports?.before || reports?.after)?.at ?? time : time;
  const gapLabel=gap ? aircraftFollowGapText()+' · '+(reports?.before?'Last':'First')+' fix '+clock(referenceTime)+' '+meridiem(referenceTime) : '';
  const gapNotice=$('camera-gap');
  if(gapNotice.hidden===gap)gapNotice.hidden=!gap;
  if(gapNotice.textContent!==gapLabel)gapNotice.textContent=gapLabel;
  const camera=makeFlightViewCamera(fix,flightViewMode,W,H,referenceTime,gap,false,flightLook);
  const display=flightDisplayCamera(camera);
  display.groundLabels=Boolean(fix.segment.kind);
  sceneLight=cityLight(Math.floor(time/60)*60,camera.lon,camera.lat);
  const fog=flightFogAt(camera,time);
  const ratio=flightSceneryRatio(),bw=Math.round(W*ratio),bh=Math.round(H*ratio);
  const key=[W,H,ratio,camera.lon,camera.lat,camera.alt,camera.heading,camera.pitch,camera.roll,camera.focal,flightViewMode,fog?.shadeKey,
    showTerrain,showRoads,showBuildings,showBuildings?cityStructures.version:0,showBridges,nightLights,nightIntensity,iadImageryOn,Math.floor(time/60)].join('|');
  if(key!==flightSceneKey){
    if(base.width!==bw)base.width=bw;
    if(base.height!==bh)base.height=bh;
    back.setTransform(ratio,0,0,ratio,0,0);back.save();
    if(camera.roll){
      back.translate(W/2,H/2);back.rotate(-camera.roll*radians);back.translate(-camera.width/2,-camera.height/2);
    }
    paintFlightViewScenery(back,camera,camera.width,camera.height,fog,ratio);
    back.restore();flightSceneKey=key;
  }
  if(flightWorld.width!==canvas.width)flightWorld.width=canvas.width;
  if(flightWorld.height!==canvas.height)flightWorld.height=canvas.height;
  flightInk.setTransform(1,0,0,1,0,0);flightInk.clearRect(0,0,flightWorld.width,flightWorld.height);
  flightInk.setTransform(pixelRatio,0,0,pixelRatio,0,0);
  const cockpit=flightViewMode==='cockpit',deck=cockpit && flightInstrumentStyle==='deck';
  if(cockpit)sizeCockpitDisplay(W,H);
  paintFlightPath(flightInk,display,fix,!cockpit);
  flightInk.save();flightContacts=paintFlightViewTraffic(flightInk,display,W,H,fix,regional,flightViewMode,
    cockpit?cockpitLabelBounds:[],fog);flightInk.restore();
  if(cockpit){
    const readings=cockpitReadings(fix,camera,time,gap);
    const air=flightAirAt(camera.target,time);
    const approach=readings.airborne && !gap?flightApproachAt(camera.target.lon,camera.target.lat,camera.target.alt,camera.course):null;
    const derived=flightHudDerived(camera,readings,approach);
    if(deck){paintFlightFrame(flightInk,W,H);paintFlightSymbology(flightInk,W,H,display,readings,derived,air,true);paintFlightDeck(flightInk,W,H,readings,derived,air,fix,camera,regional);}
    else{
      paintWindshield(flightInk,W,H,camera.frame.aircraftClass==='Helicopter');
      paintFlightSymbology(flightInk,W,H,display,readings,derived,air,false);
      if(!flightLook.yaw && !flightLook.pitch)paintFlightHudData(flightInk,W,H,readings,derived,air);
    }
    updateCockpitDisplay(readings);
  }
  updateFlightAudio(gap?null:fix.speed,cockpitVerticalSpeed(fix.segment,time),!cockpit);
  const label=identity(fix).label;
  const course=!gap && Number.isFinite(camera.course)?String((Math.round(camera.course)+360)%360).padStart(3,'0'):'—';
  const speed=!gap && Number.isFinite(fix.speed)?String(Math.round(fix.speed)):'—';
  const alt=!gap && Number.isFinite(fix.alt)?detailNumber.format(fix.alt):'—';
  const aircraftClass=camera.frame.aircraftClass;
  const hudKey=[flightViewMode,label,aircraftClass,speed,course,alt,gapLabel,fog?.report.sec].join('|');
  if(hudKey!==flightHudKey){
    flightHudKey=hudKey;
    const name=flightViewMode==='chase'?'Chase view':'Cockpit view';
    $('camera-name').textContent=name;$('camera-flight').textContent=label;
    const runway=fog?runwayVisibility(fog.report):'Unreported';
    const annotation=[aircraftClass,fog?'KSFO '+reportedVisibility(fog.report):'',
      runway!=='Unreported'?'28R RVR '+runway:'',fog?'fog estimate':''].filter(Boolean).join(' · ');
    $('camera-class').textContent=annotation;
    $('camera-class').hidden=!annotation;
    flightWorld.setAttribute('aria-label',name+' of '+[label,aircraftClass].filter(Boolean).join(', ')+' from recorded positions');
    $('pilot-speed').textContent=speed;$('pilot-course').textContent=course;$('pilot-alt').textContent=alt;
  }
  return flightContacts.map(({point,x,y})=>({...point,x,y}));
}
