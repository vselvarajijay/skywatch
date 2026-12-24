let suppressClick=false;
const mapPointers=new Map();
let dragStart=null,dragging=false,pairStart=null,pairFrame=0;
let wheelFrame=0,wheelMotion=null,wheelSaveTimer=0;
let nativeGesture=null,skipNativeSequence=false,wheelQuietUntil=0,lastCursor=null;
let nativeFrame=0,nativeMotion=null,dragFrame=0,dragMotion=null;
let dragOrbit=null,pairOrbit=null,wheelOrbit=null,controlOrbit=null,lastMapHover=null;
let lastWheelAt=-Infinity,wheelStartPoint=null;
canvas.style.touchAction='none';

function mapPoint(event){
  const r=canvas.getBoundingClientRect();
  return Number.isFinite(event.clientX)&&Number.isFinite(event.clientY)?
    [event.clientX-r.left,event.clientY-r.top]:[W/2,H/2];
}
function touchPose(){
  const [a,b]=mapPointers.values();
  const dx=b[0]-a[0],dy=b[1]-a[1];
  return {x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,distance:Math.hypot(dx,dy),angle:Math.atan2(dy,dx)*180/Math.PI};
}
function shortestTurn(degrees){return ((degrees%360+540)%360)-180;}
function applyTouchPose(){
  if(pairFrame)cancelAnimationFrame(pairFrame);
  pairFrame=0;
  const before=pairStart;
  pairStart=null;
  if(!before||mapPointers.size!==2)return;
  const after=touchPose(), separated=before.distance>2 && after.distance>2;
  transformMapGesture(before.x,before.y,after.x,is3D?before.y:after.y,
    separated?shortestTurn(after.angle-before.angle):0,separated?after.distance/before.distance:1,
    is3D?(before.y-after.y)*.28:0,pairOrbit);
}
function discardWheel(){
  if(wheelFrame)cancelAnimationFrame(wheelFrame);
  wheelFrame=0;wheelMotion=null;clearTimeout(wheelSaveTimer);
  finishMapOrbit(wheelOrbit);wheelOrbit=null;wheelStartPoint=null;
}
function flushDrag(){
  if(dragFrame)cancelAnimationFrame(dragFrame);
  dragFrame=0;
  const motion=dragMotion;dragMotion=null;
  if(!motion)return;
  if(!motion.orbit){
    panMap(motion.dx,motion.dy);draw();return;
  }
  const [x,y]=dragStart;
  transformMapGesture(x,y,x,y,motion.dx*.35,1,motion.pitch-pitch,motion.orbit);
}
canvas.addEventListener('pointerdown',event=>{
  if(event.button!==0 || mapPointers.size>=2)return;
  flushDrag();
  flushNative();
  cancelAirportFlight();
  const point=mapPoint(event);
  if(!mapPointers.size){
    suppressClick=dragging=false;dragStart=point;
    discardWheel();
    dragOrbit=event.shiftKey?beginMapOrbit(...point):null;
  }
  mapPointers.set(event.pointerId,point);
  // Test and assistive inputs can deliver events without a native pointer to capture.
  if(event.isTrusted)canvas.setPointerCapture?.(event.pointerId);
  if(mapPointers.size===2){
    dragging=suppressClick=true;discardWheel();finishMapOrbit(dragOrbit);dragOrbit=null;
    const pose=touchPose();pairOrbit=beginMapOrbit(pose.x,pose.y);
    if(nativeGesture){finishMapOrbit(nativeGesture.orbit);nativeGesture=null;skipNativeSequence=true;}
  }
});
canvas.addEventListener('pointermove',event=>{
  const previous=mapPointers.get(event.pointerId);if(!previous)return;
  const point=mapPoint(event);
  if(!dragging && Math.hypot(point[0]-dragStart[0],point[1]-dragStart[1])<4)return;
  if(mapPointers.size===2 && !pairStart)pairStart=touchPose();
  mapPointers.set(event.pointerId,point);
  suppressClick=dragging=true;
  if(mapPointers.size===2){
    // Two pointers report separately within a frame. Compose their final pose once.
    if(!pairFrame)pairFrame=requestAnimationFrame(applyTouchPose);
    return;
  }
  const dx=point[0]-previous[0],dy=point[1]-previous[1];
  if(!dx && !dy)return;
  if(dragMotion && Boolean(dragMotion.orbit)!==event.shiftKey)flushDrag();
  if(event.shiftKey && (!dragOrbit || dragOrbit.generation!==orbitGeneration)){
    dragStart=previous;dragOrbit=beginMapOrbit(...dragStart);
  }
  if(!dragMotion)dragMotion={dx:0,dy:0,pitch,orbit:event.shiftKey?dragOrbit:null};
  dragMotion.dx+=dx;
  dragMotion.dy+=dy;
  if(event.shiftKey && is3D)dragMotion.pitch=clamp(dragMotion.pitch-dy*.28,0,90);
  if(!dragFrame)dragFrame=requestAnimationFrame(flushDrag);
});
function finishPointer(event){
  if(!mapPointers.has(event.pointerId))return;
  flushDrag();
  if(pairStart)applyTouchPose();
  if(mapPointers.size===2){
    wheelQuietUntil=performance.now()+140;finishMapOrbit(pairOrbit);pairOrbit=null;
  }
  mapPointers.delete(event.pointerId);
  if(!mapPointers.size){
    if(dragging)save();
    finishMapOrbit(dragOrbit);dragOrbit=null;dragging=false;dragStart=null;
  }
}
for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,finishPointer);

function flushWheel(){
  wheelFrame=0;
  const motion=wheelMotion;wheelMotion=null;
  if(!motion||nativeGesture||skipNativeSequence||mapPointers.size>=2)return;
  transformMapGesture(motion.x,motion.y,motion.x,motion.y,motion.twist,Math.exp(motion.zoom),motion.tilt,wheelOrbit);
  clearTimeout(wheelSaveTimer);wheelSaveTimer=setTimeout(()=>{
    finishMapOrbit(wheelOrbit);wheelOrbit=null;wheelStartPoint=null;save();
  },180);
}
canvas.addEventListener('wheel',event=>{
  const unit=event.deltaMode===1?16:event.deltaMode===2?H:1;
  const dx=clamp(event.deltaX*unit,-300,300),dy=clamp(event.deltaY*unit,-300,300);
  if(!dx&&!dy)return;
  event.preventDefault();
  if(nativeGesture||skipNativeSequence||mapPointers.size>=2||performance.now()<wheelQuietUntil)return;
  const [x,y]=mapPoint(event),now=performance.now();
  if(!wheelOrbit || wheelOrbit.generation!==orbitGeneration || now-lastWheelAt>180 || Math.hypot(x-wheelStartPoint[0],y-wheelStartPoint[1])>8){
    finishMapOrbit(wheelOrbit);wheelOrbit=beginMapOrbit(x,y);wheelStartPoint=[x,y];
  }
  lastWheelAt=now;
  if(!wheelMotion)wheelMotion={x,y,twist:0,tilt:0,zoom:0};
  wheelMotion.x=x;wheelMotion.y=y;
  if(event.ctrlKey)wheelMotion.zoom-=dy*.010;
  else if(event.shiftKey)wheelMotion.twist+=(Math.abs(dx)>Math.abs(dy)?dx:dy)*.26;
  else if(is3D){wheelMotion.twist+=dx*.26;wheelMotion.tilt-=dy*.20;}
  else if(Math.abs(dx)>Math.abs(dy))wheelMotion.twist+=dx*.26;
  else wheelMotion.zoom-=dy*.0035;
  // Safari can dispatch a wheel alongside gesturestart. Let the native gesture
  // claim the frame before applying the wheel fallback.
  if(!wheelFrame)wheelFrame=requestAnimationFrame(flushWheel);
},{passive:false});

document.addEventListener('pointermove',event=>{
  if(event.pointerType!=='touch'){
    lastCursor=[event.clientX,event.clientY];
    if(event.target===canvas && !mapPointers.size)lastMapHover=mapPoint(event);
  }
},{passive:true,capture:true});
document.addEventListener('pointerout',event=>{
  if(event.pointerType!=='touch' && !event.relatedTarget)lastCursor=null;
},{passive:true,capture:true});
function applyControlOrbit(nextPitch,nextYaw){
  const point=lastMapHover || [W/2,H/2];
  if(!controlOrbit || controlOrbit.generation!==orbitGeneration)controlOrbit=beginMapOrbit(...point);
  transformMapGesture(point[0],point[1],point[0],point[1],shortestTurn(yaw-nextYaw),1,nextPitch-pitch,controlOrbit);
}
function finishControlOrbit(){finishMapOrbit(controlOrbit);controlOrbit=null;}
for(const control of [$('pitch'),$('yaw')]){
  control.addEventListener('pointerdown',finishControlOrbit);
  for(const name of ['pointerup','pointercancel','keyup','blur'])control.addEventListener(name,finishControlOrbit);
}
function nativePoint(event,fallback){
  if(Number.isFinite(event.clientX)&&Number.isFinite(event.clientY)&&(event.clientX!==0||event.clientY!==0)){
    return mapPoint(event);
  }
  if(fallback)return fallback;
  if(lastCursor){
    const rect=canvas.getBoundingClientRect();
    return [lastCursor[0]-rect.left,lastCursor[1]-rect.top];
  }
  return event.target===canvas?[W/2,H/2]:null;
}
function gestureOverMap(event,point){
  if(!point)return false;
  if(event.target===canvas)return true;
  if(event.target!==document && event.target!==document.documentElement && event.target!==document.body)return false;
  const rect=canvas.getBoundingClientRect();
  return point[0]>=0 && point[1]>=0 && point[0]<rect.width && point[1]<rect.height &&
    document.elementFromPoint(rect.left+point[0],rect.top+point[1])===canvas;
}
// WebKit can target the document even when the trackpad cursor is over the map.
// A single capture listener receives both document- and canvas-targeted events.
const gestureOptions={capture:true,passive:false};
function flushNative(){
  if(nativeFrame)cancelAnimationFrame(nativeFrame);
  nativeFrame=0;
  const motion=nativeMotion;nativeMotion=null;
  if(!motion || !nativeGesture)return;
  const [x,y]=motion.start,[nx,ny]=nativeGesture.point;
  transformMapGesture(x,y,nx,is3D?y:ny,motion.turn,motion.zoom/zoom,motion.pitch-pitch,nativeGesture.orbit);
}
document.addEventListener('gesturestart',event=>{
  const point=nativePoint(event,null);
  if(!gestureOverMap(event,point))return;
  event.preventDefault();flushNative();discardWheel();
  if(nativeGesture)finishMapOrbit(nativeGesture.orbit);
  skipNativeSequence=mapPointers.size>0;
  if(skipNativeSequence){nativeGesture=null;return;}
  nativeGesture={point,orbit:beginMapOrbit(...point),scale:Number.isFinite(event.scale)&&event.scale>0?event.scale:1,
    rotation:Number.isFinite(event.rotation)?event.rotation:0};
},gestureOptions);
document.addEventListener('gesturechange',event=>{
  if(!nativeGesture&&!skipNativeSequence)return;
  event.preventDefault();
  if(skipNativeSequence||!nativeGesture)return;
  const old=nativeGesture;
  const point=nativePoint(event,old.point);
  const scale=Number.isFinite(event.scale)&&event.scale>0?event.scale:old.scale;
  const rotation=Number.isFinite(event.rotation)?event.rotation:old.rotation;
  if(rotation===old.rotation && scale===old.scale && point[0]===old.point[0] && point[1]===old.point[1])return;
  const turn=shortestTurn(rotation-old.rotation);
  const tilt=is3D?(old.point[1]-point[1])*.28:0;
  // Preserve a follow-mode pinch before a twist transfers the camera to a
  // different object. Other samples can share one paint per display frame.
  if(nativeMotion && aircraftFollowId() && !nativeMotion.turn && nativeMotion.pitch===pitch && (turn || tilt))flushNative();
  if(!nativeMotion)nativeMotion={start:old.point,turn:0,zoom,pitch};
  nativeMotion.turn+=turn;
  nativeMotion.zoom=clamp(nativeMotion.zoom*(scale/old.scale),minZoom(),maxZoom());
  nativeMotion.pitch=clamp(nativeMotion.pitch+tilt,0,90);
  old.point=point;old.scale=scale;old.rotation=rotation;
  if(!old.started){
    // Start orbiting moving aircraft as soon as the first change arrives.
    old.started=true;flushNative();
  }else if(!nativeFrame)nativeFrame=requestAnimationFrame(flushNative);
},gestureOptions);
function finishNative(event){
  if(!nativeGesture&&!skipNativeSequence)return;
  event.preventDefault();
  flushNative();
  if(nativeGesture){finishMapOrbit(nativeGesture.orbit);save();}
  nativeGesture=null;skipNativeSequence=false;wheelQuietUntil=performance.now()+140;
}
document.addEventListener('gestureend',finishNative,gestureOptions);
document.addEventListener('gesturecancel',finishNative,gestureOptions);
window.addEventListener('blur',()=>{
  flushDrag();flushNative();discardWheel();
  if(pairFrame)cancelAnimationFrame(pairFrame);
  if(mapPointers.size||dragging||nativeGesture||skipNativeSequence)save();
  finishMapOrbit(dragOrbit);finishMapOrbit(pairOrbit);finishMapOrbit(nativeGesture?.orbit);finishMapOrbit(controlOrbit);
  dragOrbit=pairOrbit=controlOrbit=null;pairFrame=0;pairStart=nativeGesture=dragStart=lastCursor=null;
  mapPointers.clear();dragging=skipNativeSequence=false;
});

$('zoom-in').addEventListener('click',()=>{changeZoom(zoom*1.5);save();});
$('zoom-out').addEventListener('click',()=>{changeZoom(zoom/1.5);save();});
$('fit').addEventListener('click',()=>{cancelAirportFlight();fitGround();draw();save();});
$('inspect').addEventListener('change',()=>{
  const id=$('inspect').value;
  inspectMenuOpen=false;
  selectTraffic(hit.find(p=>p.segment.id===id) || inspectSnapshot.get(id));
  inspectKey='';
  lastUiTime = -1;
  draw();
  save();
});
