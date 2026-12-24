// One replay clock and one decoded archive serve all three promo views.
if(promoMap && aircraftFollowId()){
  function panelFrame(panel){
    const width=panel.clientWidth,height=panel.clientHeight;
    if(width<2 || height<2)return null;
    const ratio=Math.min(1.5,window.devicePixelRatio||1,1440/width,900/height);
    const w=Math.round(width*ratio),h=Math.round(height*ratio);
    if(panel.width!==w)panel.width=w;
    if(panel.height!==h)panel.height=h;
    const pen=panel.getContext('2d');
    pen.setTransform(w/width,0,0,h/height,0,0);
    return {pen,width,height};
  }

  function paintFlightHud(c,w,h,readings){
    const compact=w<410 || h<240;
    c.save();c.lineJoin='round';c.textAlign='center';c.textBaseline='middle';
    c.font='600 '+(compact?11:14)+'px ui-monospace, monospace';
    const heading=readings.course;
    if(Number.isFinite(heading)){
      const cy=compact?17:23;
      const spacing=compact?11:16;
      c.fillStyle='#0a191ed9';
      c.beginPath();c.roundRect(w/2-spacing*4.5,cy-10,spacing*9,20,4);c.fill();
      c.strokeStyle='#b9d5c6';c.lineWidth=1;
      const tick=Math.floor(heading/5)*5;
      for(let n=tick-20;n<=tick+25;n+=5){
        const x=w/2+(n-heading)*spacing/5;
        if(Math.abs(x-w/2)>spacing*4 || Math.abs(x-w/2)<spacing)continue;
        c.beginPath();c.moveTo(x,cy-7);c.lineTo(x,cy-(n%10?3:0));c.stroke();
      }
      c.fillStyle='#d2ffe7';c.fillText(String(Math.round(heading)%360).padStart(3,'0')+'°',w/2,cy+1);
    }
    const middle=h*.58,boxW=compact?48:63,boxH=compact?32:39,inset=compact?7:16;
    function readout(x,title,value){
      c.fillStyle='#0d1f25e5';c.strokeStyle='#a1b9b24f';c.lineWidth=1;
      c.beginPath();c.roundRect(x,middle-boxH/2,boxW,boxH,4);c.fill();c.stroke();
      c.font='600 '+(compact?8:9)+'px ui-monospace,monospace';c.fillStyle='#a9bfb7';
      c.fillText(title,x+boxW/2,middle-boxH*.22);
      c.font='600 '+(compact?13:17)+'px ui-monospace,monospace';c.fillStyle='#c0ffdd';
      c.fillText(Number.isFinite(value)?Math.round(value).toLocaleString('en-US'):'—',x+boxW/2,middle+boxH*.19);
    }
    readout(inset,'GS · KT',readings.speed);
    readout(w-inset-boxW,'ALT · FT',readings.altitude);
    if(readings.attitudeValid){
      c.translate(w/2,h/2);c.rotate(-readings.bank*radians);
      c.strokeStyle='#ceeed691';c.fillStyle='#cee8d9';c.lineWidth=1;
      c.font='9px ui-monospace,monospace';c.textAlign='left';
      for(let degrees=-15;degrees<=15;degrees+=5){
        const y=(readings.pitch-degrees)*(compact?2.4:3.5);
        if(Math.abs(y)>h*.19 || Math.abs(y)<7)continue;
        const half=degrees===0?26:degrees%10===0?18:12;
        c.beginPath();c.moveTo(-half,y);c.lineTo(-4,y);c.moveTo(4,y);c.lineTo(half,y);c.stroke();
        if(degrees%10===0 && degrees!==0)c.fillText(String(Math.abs(degrees)),half+3,y);
      }
    }
    c.restore();
  }

  const buffers={
    cockpit:{canvas:document.createElement('canvas')},
    chase:{canvas:document.createElement('canvas')},
  };
  let frameId=0;
  function renderPromo({time:at,cockpit,chase,mapMode='follow'}){
    if(!Number.isFinite(at))throw new TypeError('A replay time is required');
    time=clamp(at,0,recordingSeconds);
    promoMapMode=mapMode==='surface'?'surface':'follow';
    const {regionalPositions,counts}=draw();
    const fix=aircraftFollow.fix,waiting=aircraftFollowWaiting(),reports=aircraftFollow.reports;
    const poseTime=waiting?(reports?.before || reports?.after)?.at??time:time;
    const callsign=identity(fix).label;
    let readings;
    for(const [mode,panel] of [['cockpit',cockpit],['chase',chase]]){
      const frame=panelFrame(panel);
      if(!frame)continue;
      const {pen,width,height}=frame;
      const camera=makeFlightViewCamera(fix,mode,width,height,poseTime,waiting,mode==='chase');
      camera.renderBuffers=buffers[mode];
      const fog=flightFogAt(camera,time);
      pen.save();
      paintFlightViewScenery(pen,camera,width,height,fog);
      const contacts=paintFlightViewTraffic(pen,camera,width,height,fix,regionalPositions,mode,[],fog);
      if(mode==='cockpit'){
        readings=cockpitReadings(fix,camera,time,waiting);
        paintWindshield(pen,width,height,camera.frame.aircraftClass==='Helicopter');
        paintFlightHud(pen,width,height,readings);
      }
      pen.restore();
      panel.dataset.time=String(time);
      panel.dataset.callsign=callsign;
      panel.dataset.contactCount=String(contacts.filter(c=>!c.subject && c.painted).length);
      panel.dataset.vehicleCount=String(contacts.filter(c=>c.groundVehicle && c.painted).length);
    }
    canvas.dataset.time=String(time);
    canvas.dataset.callsign=callsign;
    frameId++;
    return {callsign,...counts,lat:fix.lat,lon:fix.lon,altitude:readings?.altitude??null,
      speed:readings?.speed??null,track:readings?.course??null,verticalRate:readings?.verticalSpeed??null,waiting};
  }
  window.flightpathPromo={render:renderPromo,get time(){return time;},get frameId(){return frameId;}};
  // Embedding and rendering require this same-origin replay to be accessible
  // to the parent. A public replay embedded elsewhere remains self-contained.
  try{
    const parentWindow=window.parent;
    parentWindow.dispatchEvent(new parentWindow.CustomEvent('flightpath-promo-ready',{detail:{camera:window.flightpathPromo}}));
  }catch(error){if(error.name!=='SecurityError')throw error;}
}
