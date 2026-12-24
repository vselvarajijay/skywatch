// Head movement, chase boom and full-view controls for both flight cameras.
const flightLook={yaw:0,pitch:0,zoom:1};
let flightLookDrag=null,flightImmersive=false,flightGpuRatio=2,flightPace=null;
const flightTools=Object.fromEntries(['panel','path','sound','center','immersive'].map(k=>[k,$('tool-'+k)]));

// Render at display density, stepping down only when playback can't keep up.
function flightSceneryRatio(){
  const full=Math.min(2,pixelRatio);
  if(!flightSceneryGpu.active && flightSceneryGpu.status!=='idle')return Math.min(1,pixelRatio);
  if(!playing){flightPace=null;return Math.min(full,Math.max(1,flightGpuRatio));}
  const now=performance.now();
  flightPace??={last:now,frames:0,total:0,before:0,settled:false};
  const pace=flightPace,gap=now-pace.last;pace.last=now;
  if(!pace.settled && gap<400){
    pace.total+=gap;
    if(++pace.frames===24){
      const mean=pace.total/24;pace.frames=pace.total=0;
      // If fewer pixels didn't help, the delay is elsewhere: keep the detail.
      if(pace.before && mean>pace.before*.88){flightGpuRatio=pace.ratio;pace.settled=true;}
      else if(mean>25 && Math.min(full,flightGpuRatio)>.8){
        pace.before=mean;pace.ratio=Math.min(full,flightGpuRatio);flightGpuRatio=Math.max(.75,pace.ratio*.75);
      }else pace.before=0;
    }
  }
  return Math.min(full,flightGpuRatio);
}
function syncFlightTools(){
  const deck=flightInstrumentStyle==='deck';
  root.dataset.flightPanel=flightInstrumentStyle;
  flightTools.panel.setAttribute('aria-label',deck?'Glass flight deck. Switch to HUD':'Head-up display. Switch to glass flight deck');
  flightTools.path.setAttribute('aria-pressed',String(showFlightPath));
  flightTools.sound.setAttribute('aria-pressed',String(flightAudio.on));
  flightTools.immersive.setAttribute('aria-pressed',String(flightImmersive));
  flightTools.immersive.textContent=flightImmersive?'Exit full view':'Full view';
  flightTools.center.hidden=!flightLook.yaw && !flightLook.pitch && flightLook.zoom===1;
}
function resetFlightLook(render=true){
  Object.assign(flightLook,{yaw:0,pitch:0,zoom:1});flightLookDrag=null;syncFlightTools();
  if(render)draw();
}
function toggleFlightPanel(){flightInstrumentStyle=flightInstrumentStyle==='deck'?'hud':'deck';cockpitLayoutKey='';syncFlightTools();draw();}
function toggleFlightPath(){showFlightPath=!showFlightPath;syncFlightTools();draw();}
function toggleFlightSound(){flightAudio.on=!flightAudio.on && startFlightAudio();syncFlightTools();draw();}
function setFlightImmersive(on){
  if(on===flightImmersive)return;
  flightImmersive=on;
  if(on)root.dataset.immersive='';else delete root.dataset.immersive;
  document.documentElement.style.overflow=on?'hidden':'';
  const stage=root.querySelector('.at-stage');
  // The fixed layout already fills the window if full screen is refused.
  if(on)stage.requestFullscreen?.().catch(()=>{});
  else if(document.fullscreenElement===stage)document.exitFullscreen().catch(()=>{});
  syncFlightTools();
}
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement && flightImmersive)setFlightImmersive(false);});
flightTools.panel.addEventListener('click',toggleFlightPanel);
flightTools.path.addEventListener('click',toggleFlightPath);
flightTools.sound.addEventListener('click',toggleFlightSound);
flightTools.center.addEventListener('click',()=>resetFlightLook());
flightTools.immersive.addEventListener('click',()=>setFlightImmersive(!flightImmersive));

flightWorld.addEventListener('pointerdown',event=>{
  if(event.button!==0)return;
  flightLookDrag={id:event.pointerId,x:event.clientX,y:event.clientY,yaw:flightLook.yaw,pitch:flightLook.pitch,moved:false};
});
flightWorld.addEventListener('pointermove',event=>{
  const drag=flightLookDrag;
  if(!drag || drag.id!==event.pointerId || !event.buttons)return;
  const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
  if(!drag.moved){if(Math.hypot(dx,dy)<9)return;drag.moved=true;flightWorld.setPointerCapture(event.pointerId);}
  const chase=flightViewMode==='chase',rate=(chase?.32:Math.min(.12,60/H))/(chase?1:flightLook.zoom);
  const turned=drag.yaw-dx*rate;
  flightLook.yaw=chase?((turned+180)%360+360)%360-180:clamp(turned,-140,140);
  flightLook.pitch=clamp(drag.pitch+dy*rate*(chase?-1:1),chase?-56:-40,chase?24:45);
  syncFlightTools();draw();
});
flightWorld.addEventListener('dblclick',()=>resetFlightLook());
flightWorld.addEventListener('wheel',event=>{
  // A normal page keeps its scroll. Zoom belongs to full view and pinches.
  if(!flightImmersive && !event.ctrlKey)return;
  event.preventDefault();
  flightLook.zoom=clamp(flightLook.zoom*Math.exp(-event.deltaY*.0016),flightViewMode==='chase'?.35:1,flightViewMode==='chase'?2.4:6);
  if(Math.abs(flightLook.zoom-1)<.02)flightLook.zoom=1;
  syncFlightTools();draw();
},{passive:false});
document.addEventListener('keydown',event=>{
  if(flightViewMode==='map' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey ||
     root.querySelector('dialog[open]') || event.target.closest?.('input:not([type=range]),select,textarea,[contenteditable]'))return;
  const key=event.key.toLowerCase();
  if(key===' ' && event.target.closest?.('button,summary,a'))return;
  const action={' ':()=>{setPlay(!playing);save();},i:toggleFlightPanel,p:toggleFlightPath,m:toggleFlightSound,
    c:()=>resetFlightLook(),f:()=>setFlightImmersive(!flightImmersive),
    v:()=>changeFlightView(flightViewMode==='cockpit'?'chase':'cockpit')}[key];
  if(!action || event.repeat)return;
  event.preventDefault();action();
});
