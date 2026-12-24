// The inspection uses the selected recording segment even when its next position is missing.
const aircraftInspection = (() => {
  const dialog=$('aircraft-dialog'), trigger=$('aircraft-inspect'), studio=$('aircraft-studio');
  const pen=studio.getContext('2d');
  let selection=null, profile=null, resumePlayback=false, cutaway=false;
  let yaw=40,pitch=18,magnification=1,panX=0,panY=0,paintRequest=0;
  const pointers=new Map();
  const metres=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});

  function sync(point){
    selection=point && point.segment.id===selected ? point.segment : null;
    const available=selected && (selection ? (!selection.kind || selection.kind==='aircraft') :
      localSegmentsById.has(selected) || followArchive.tracks[selected]);
    const hide=!available;
    if(trigger.hidden!==hide)trigger.hidden=hide;
  }

  function redraw(){
    paintRequest=0;
    if(!dialog.open || !profile)return;
    const width=studio.clientWidth,height=studio.clientHeight;
    if(width<=0 || height<=0)return;
    const ratio=Math.min(2,window.devicePixelRatio || 1);
    const pixelsWide=Math.round(width*ratio),pixelsHigh=Math.round(height*ratio);
    if(studio.width!==pixelsWide)studio.width=pixelsWide;
    if(studio.height!==pixelsHigh)studio.height=pixelsHigh;
    pen.setTransform(pixelsWide/width,0,0,pixelsHigh/height,0,0);
    pen.clearRect(0,0,width,height);
    pen.save();
    pen.translate(panX,panY);
    // In a wide window frame the cabin along its length. The wings can extend
    // beyond the cutaway, leaving the rows and aisles large enough to inspect.
    const cabinScale=cutaway && profile.cabin ? clamp(.86*width/height,1,2.45) : 1;
    drawAircraftInspection(pen,profile,{width,height,yaw,pitch,zoom:magnification*cabinScale,cutaway});
    pen.restore();
  }
  function schedule(){
    if(dialog.open && !paintRequest)paintRequest=requestAnimationFrame(redraw);
  }
  function pan(x,y){
    panX=clamp(x,-studio.clientWidth*.5*magnification,studio.clientWidth*.5*magnification);
    panY=clamp(y,-studio.clientHeight*.5*magnification,studio.clientHeight*.5*magnification);
    schedule();
  }
  function setZoom(value,anchorX=0,anchorY=0){
    const next=clamp(value,.65,3.5),factor=next/magnification;
    magnification=next;
    pan(anchorX+(panX-anchorX)*factor,anchorY+(panY-anchorY)*factor);
    $('aircraft-reset').textContent=Math.round(magnification*100)+'%';
    $('aircraft-gestures').textContent=magnification>1.15 ?
      (matchMedia('(pointer:coarse)').matches?'Drag to orbit · Two fingers to pan and zoom':'Drag to orbit · Shift-drag to pan') :
      'Drag to orbit · Scroll or pinch to zoom';
    $('aircraft-minus').disabled=magnification<=.65;
    $('aircraft-plus').disabled=magnification>=3.5;
    schedule();
  }
  function resetPose(side=false){
    yaw=side?90:cutaway?76:40;
    pitch=side?0:cutaway?61:18;
    panX=0;panY=0;
    magnification=1;
    setZoom(1);
  }

  function link(id,url){
    const el=$(id);
    if(url)el.href=url;else el.removeAttribute('href');
    el.hidden=!url;
  }
  function setMode(interior,side=false){
    cutaway=Boolean(interior && profile.known);
    $('aircraft-exterior').setAttribute('aria-pressed',String(!cutaway));
    $('aircraft-cutaway').setAttribute('aria-pressed',String(cutaway));
    $('aircraft-cutaway').disabled=!profile.known;
    const cabin=profile.cabin;
    let note;
    if(!profile.known){
      note=profile.aircraftClass ? 'Representative '+profile.aircraftClass.toLowerCase()+' model. Type-specific dimensions are unknown.' :
        'Generic airframe. This recording has limited type details.';
    }else if(!cutaway){
      note=profile.livery.known ? 'Type model with representative operator colors.' : 'Type model with a neutral paint scheme.';
    }else if(cabin?.kind==='passenger'){
      const groups=cabin.sections?.length ?
        cabin.sections.map(section=>section.label+' '+section.blocks.join('–')).join(' / ') :
        cabin.blocks?.length ? cabin.blocks.join('–')+' seating' : '';
      const sample=cabin.source?'Example operator layout':'Illustrative cabin layout';
      note=[sample,groups].filter(Boolean).join(' · ')+'. Seating can vary by aircraft.';
    }else if(cabin?.kind==='cargo'){
      note='Illustrative cargo deck and fuselage frames.';
    }else{
      note='Illustrative fuselage frames. Cabin configuration is unknown.';
    }
    $('aircraft-note').textContent=note;
    studio.setAttribute('aria-label',(cutaway?'Cutaway of ':'Exterior of ')+profile.name+'. '+note);
    link('aircraft-cabin-source',cutaway?cabin?.source:null);
    resetPose(side);
  }

  function open(mode){
    if(!selected || trigger.hidden || dialog.open)return false;
    let segment=selection,seconds=time;
    if(!segment){
      const {before,after}=adjacentFollowReports(selected,time);
      const report=before && (!after || time-before.at<=after.at-time)?before:after;
      if(!report)return false;
      segment=report.segment;
      seconds=report.at;
    }
    profile=getAircraftProfile(segment,seconds);
    const callsign=segment.callsigns[bracket(segment.callsigns,seconds)]?.[1];
    const identity=[profile.operatorName,callsign||(!segment.reg?segment.id.toUpperCase():null),
      segment.reg||'Registration unreported'].filter(Boolean);
    $('aircraft-class').textContent=(profile.aircraftClass || 'Aircraft')+' inspection';
    $('aircraft-name').textContent=profile.name;
    $('aircraft-identity').textContent=[...new Set(identity)].join(' · ');
    $('aircraft-code').textContent=profile.type || '';
    $('aircraft-length').textContent=profile.known?metres.format(profile.length)+' m':'Unknown';
    $('aircraft-span-label').textContent=profile.family==='rotor'?'Rotor diameter':'Wingspan';
    $('aircraft-span').textContent=profile.known?metres.format(profile.span)+' m':'Unknown';
    $('aircraft-engines-label').textContent=profile.engineBasis && profile.engineBasis!=='Type reference'?profile.engineBasis:'Type powerplant';
    $('aircraft-engines').textContent=profile.engines===0?'Unpowered':
      Number.isFinite(profile.engines)?(profile.engine?profile.engines+' × '+profile.engine:
        profile.engines+(profile.engines===1?' engine':' engines')):profile.engine || 'Unknown';
    link('aircraft-source',profile.source);
    link('aircraft-fan',profile.fan?.source);
    if(profile.fan)$('aircraft-fan').textContent='Fan diameter '+profile.fan.inches+' in ↗';
    $('aircraft-engine-source').textContent=profile.engineBasis==='Type reference'?'Engine reference ↗':'Engine record ↗';
    link('aircraft-engine-source',profile.engineSource && profile.engineSource!==profile.source?profile.engineSource:null);
    resumePlayback=playing;
    if(playing)setPlay(false);
    dialog.showModal();
    setMode(mode==='cutaway',mode==='side');
    return true;
  }

  trigger.addEventListener('click',()=>open('exterior'));
  function finish(){
    if(!profile || dialog.open)return;
    cancelAnimationFrame(paintRequest);paintRequest=0;
    pointers.clear();profile=null;
    if(resumePlayback && !document.hidden)setPlay(true);
    resumePlayback=false;
    trigger.focus({preventScroll:true});
  }
  function close(){
    dialog.close();
    finish();
  }
  $('aircraft-close').addEventListener('click',close);
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('keydown',event=>{
    if((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='k'){
      event.preventDefault();
      event.stopPropagation();
    }
  });
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const {left,right,top,bottom}=dialog.getBoundingClientRect();
    if(event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom)close();
  });
  dialog.addEventListener('close',finish);
  $('aircraft-exterior').addEventListener('click',()=>setMode(false));
  $('aircraft-cutaway').addEventListener('click',()=>setMode(true));
  $('aircraft-side').addEventListener('click',()=>resetPose(true));
  $('aircraft-minus').addEventListener('click',()=>setZoom(magnification/1.25));
  $('aircraft-plus').addEventListener('click',()=>setZoom(magnification*1.25));
  $('aircraft-reset').addEventListener('click',()=>resetPose());
  function orbit(dx,dy){
    yaw=(yaw+dx+360)%360;
    pitch=clamp(pitch+dy,-86,89);
    schedule();
  }
  studio.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    studio.focus({preventScroll:true});
    studio.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId,[event.clientX,event.clientY]);
  });
  studio.addEventListener('pointermove',event=>{
    const previous=pointers.get(event.pointerId);
    if(!previous)return;
    const dx=event.clientX-previous[0],dy=event.clientY-previous[1];
    if(pointers.size===2){
      const other=[...pointers].find(([id])=>id!==event.pointerId)[1];
      const before=Math.hypot(previous[0]-other[0],previous[1]-other[1]);
      const after=Math.hypot(event.clientX-other[0],event.clientY-other[1]);
      const rect=studio.getBoundingClientRect();
      const anchorX=(previous[0]+other[0]-rect.width)/2-rect.left;
      const anchorY=(previous[1]+other[1]-rect.height)/2-rect.top;
      if(before>2 && after>2)setZoom(magnification*after/before,anchorX,anchorY);
      pan(panX+dx/2,panY+dy/2);
    }else if(pointers.size===1){
      if(event.shiftKey)pan(panX+dx,panY+dy);else orbit(dx*.48,dy*.4);
    }
    pointers.set(event.pointerId,[event.clientX,event.clientY]);
  });
  studio.addEventListener('lostpointercapture',event=>pointers.delete(event.pointerId));
  studio.addEventListener('wheel',event=>{
    event.preventDefault();
    const unit=event.deltaMode===1?16:event.deltaMode===2?studio.clientHeight:1;
    const rect=studio.getBoundingClientRect();
    setZoom(magnification*Math.exp(-clamp(event.deltaY*unit,-240,240)*.003),
      event.clientX-rect.left-rect.width/2,event.clientY-rect.top-rect.height/2);
  },{passive:false});
  studio.addEventListener('keydown',event=>{
    switch(event.key){
      case 'ArrowLeft':if(event.shiftKey)pan(panX-25,panY);else orbit(-10,0);break;
      case 'ArrowRight':if(event.shiftKey)pan(panX+25,panY);else orbit(10,0);break;
      case 'ArrowUp':if(event.shiftKey)pan(panX,panY-25);else orbit(0,8);break;
      case 'ArrowDown':if(event.shiftKey)pan(panX,panY+25);else orbit(0,-8);break;
      case '+':case '=':setZoom(magnification*1.25);break;
      case '-':setZoom(magnification/1.25);break;
      case 'Home':resetPose();break;
      default:return;
    }
    event.preventDefault();event.stopPropagation();
  });
  new ResizeObserver(schedule).observe(studio);
  return {sync,open};
})();
function syncAircraftInspection(point){aircraftInspection.sync(point);}
function openAircraftInspection(mode='exterior'){return aircraftInspection.open(mode);}
