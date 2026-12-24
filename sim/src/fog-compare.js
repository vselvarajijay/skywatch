// Two north-up maps share one camera and one elapsed local-morning clock.
function setupFogComparison({weather,traffic,images,motion=null,fogCases=null}){
  const duration=Math.min(fogRecording.weather.duration,weather.duration);
  const startLon=-122.32,startNorth=merc(37.67),zone='America/Los_Angeles';
  const caseId=query.get('severity')==='dense'?'dense':'original';
  function param(key,lo,hi,fallback){
    const raw=query.get(key),v=Number(raw);
    return raw!==null && Number.isFinite(v) && v>=lo && v<=hi?v:fallback;
  }
  let lon=param('mapLon',-180,180,startLon),north=merc(param('mapLat',-85,85,37.67));
  let magnification=param('mapZoom',.5,8,1),elapsed=clamp(Number(query.get('t'))||0,0,duration);
  let rate=[1,10,60,120,300].includes(+query.get('speed'))?+query.get('speed'):300;
  let running=false,request=0,previous=0,projection=null,airframe=null;

  const mast=root.querySelector('.at-mast');
  const main=document.createElement('div');
  root.replaceChildren(mast,main);
  root.setAttribute('aria-label','SFO fog and clear morning comparison');
  mast.classList.add('fc-mast');
  mast.querySelector('.at-product').textContent='Airspace replay';
  const back=document.createElement('a');back.textContent='Back to replay';
  back.href='?recording=fog&airport=SFO&view=airport&speed='+rate+'&t='+Math.floor(elapsed)+(caseId==='dense'?'&severity=dense':'');
  back.addEventListener('click',()=>{
    const url=new URL(back.href);
    if(caseId==='dense')url.searchParams.set('severity','dense');
    url.searchParams.set('t',Math.round(elapsed));url.searchParams.set('speed',rate);
    if(running)url.searchParams.set('play','1');else url.searchParams.delete('play');
    back.href=url;
  });
  mast.querySelector('nav').replaceChildren(back);
  main.className='at-wrap fc-main';
  main.innerHTML=`<header class="fc-heading"><div><h1>SFO weather comparison</h1><p class="fc-window"></p></div>
    <div class="fc-map-controls" role="group" aria-label="Both maps"><label><input type="checkbox" class="fc-clouds" checked> Clouds</label>
    <button type="button" class="fc-out" aria-label="Zoom out on both maps">−</button><button type="button" class="fc-in" aria-label="Zoom in on both maps">+</button>
    <button type="button" class="fc-reset">Reset view</button></div></header>
    <div class="fc-panes"></div>
    <section class="fc-transport" aria-label="Synchronized playback">
      <div class="fc-transport-head"><button type="button" class="fc-play" aria-label="Play both recordings" aria-pressed="false">▶</button>
      <div class="fc-clock"><span>Local time on both days</span><strong></strong></div>
      <label class="fc-rate">Speed <select aria-label="Playback speed"></select></label></div>
      <input type="range" class="fc-seek" aria-label="Time on both recordings" min="0" step="1">
      <div class="fc-hours" aria-hidden="true"><span>7 am</span><span>8</span><span>9</span><span>10</span><span>11</span><span>Noon</span><span>1 pm</span></div>
    </section>
    <div class="fc-notes"><span class="fc-key"><i></i> Airborne aircraft <i></i> Aircraft on ground</span><span>Cloud motion is interpolated between GOES scans. Visibility comes from KSFO reports.</span></div>
    <details class="fc-sources"><summary>Coverage and sources</summary><div></div></details>`;
  document.title='SFO fog and clear mornings · OpenFlightPath';
  const control=selector=>main.querySelector('.fc-'+selector);
  const seek=control('seek'),play=control('play'),clouds=control('clouds'),speedMenu=control('rate').querySelector('select');
  clouds.checked=query.get('clouds')!=='0';
  for(const n of [1,10,60,120,300])speedMenu.add(new Option(n+'×',n));
  speedMenu.value=String(rate);seek.max=duration;
  const dateFormat=new Intl.DateTimeFormat('en-US',{timeZone:zone,month:'long',day:'numeric',year:'numeric'});
  const menuDate=new Intl.DateTimeFormat('en-US',{timeZone:zone,month:'short',day:'numeric',year:'numeric'});
  const timeFormat=new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  const clockFormat=new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'numeric',minute:'2-digit',second:'2-digit'});
  const weekday=new Intl.DateTimeFormat('en-US',{weekday:'long',timeZone:zone});
  const weekFog=weekday.format(Date.parse(fogRecording.weather.startUTC)),weekClear=weekday.format(Date.parse(weather.startUTC));
  control('window').textContent=(weekFog===weekClear?weekFog+' flights':'Recorded flights')+' · 7 am–1 pm Pacific local time';

  function makePane(name,wx,recording,scans,vectors){
    const element=document.createElement('section');
    element.className='fc-pane';element.setAttribute('aria-label',name);
    element.innerHTML=`<header><div><h2></h2><p class="fc-date"></p></div><div class="fc-reading"><span>KSFO visibility</span><strong></strong></div></header>
      <div class="fc-map" tabindex="0" role="group" aria-label="Map. Drag or use arrow keys to pan both maps.">
        <canvas class="fc-base" aria-hidden="true"></canvas><canvas class="fc-cloud" aria-hidden="true"></canvas>
        <canvas class="fc-traffic" role="img"></canvas>
      </div>
      <div class="fc-trend"><div class="fc-vtitle"><span>Visibility · 0–10 mi</span><span class="fc-low-time"></span></div><svg viewBox="0 0 240 30" preserveAspectRatio="none" role="img" aria-label="KSFO reported visibility from 7 am to 1 pm, zero to ten miles">
        <path class="fc-vgrid" d="M0 3 H240 M0 27 H240"></path><path class="fc-vline"></path><line class="fc-vnow" y1="0" y2="30"></line></svg></div>
      <div class="fc-meta"><span class="fc-count"></span><span class="fc-met"></span></div>
      <div class="fc-conditions"><span class="fc-runway"></span><span class="fc-scan"></span></div>`;
    element.querySelector('h2').textContent=name;
    const epoch=Date.parse(wx.startUTC);
    element.querySelector('.fc-date').textContent=dateFormat.format(epoch);
    if(fogCases && name==='Fog at SFO'){
      const menu=document.createElement('select');menu.className='fc-case';menu.setAttribute('aria-label','Fog recording');
      for(const [id,choice] of Object.entries(fogCases)){
        const day=menuDate.format(Date.parse(choice.startUTC));
        menu.add(new Option(day+(id==='dense'?' · Denser fog':''),id));
      }
      menu.value=caseId;
      menu.onchange=()=>{
        const url=new URL(location.href);
        if(menu.value==='dense')url.searchParams.set('severity','dense');else url.searchParams.delete('severity');
        url.searchParams.set('t',Math.floor(elapsed));url.searchParams.set('speed',rate);
        url.searchParams.set('mapZoom',magnification);url.searchParams.set('mapLon',lon);
        url.searchParams.set('mapLat',Math.atan(Math.sinh(north*radians))/radians);
        if(!clouds.checked)url.searchParams.set('clouds','0');else url.searchParams.delete('clouds');
        if(running)url.searchParams.set('play','1');else url.searchParams.delete('play');
        location.assign(url);
      };
      const stamp=element.querySelector('.fc-date');
      stamp.classList.add('sr-only');stamp.after(menu);
    }
    const actions=document.createElement('div');
    if(name==='Fog at SFO'){
      actions.className='fc-scene-links';element.append(actions);
      const profile=document.createElement('a');
      profile.textContent='View fog in 3D';
      const syncProfile=()=>{
        const params=new URLSearchParams({recording:'fog',airport:'SFO',view:'fog-profile',t:String(Math.round(elapsed)),speed:String(rate)});
        if(caseId==='dense')params.set('severity','dense');
        if(running)params.set('play','1');
        profile.href='?'+params;
      };
      syncProfile();
      profile.addEventListener('click',syncProfile);profile.addEventListener('contextmenu',syncProfile);
      actions.append(profile);
    }
    if(caseId==='dense' && name==='Fog at SFO' && fogCases?.dense?.approach){
      const {id,t,callsign}=fogCases.dense.approach;
      const a=document.createElement('a'),stamp=timeFormat.format(epoch+t*1000);
      a.className='fc-approach';a.textContent=callsign+' cockpit · '+stamp;
      a.title='Jump to '+callsign+' on final approach at '+stamp;
      const url=new URL(location.href);url.search=new URLSearchParams({recording:'fog',severity:'dense',airport:'SFO',view:'surface',track:id,t:String(t),camera:'cockpit',speed:'1'});
      a.href=url;actions.append(a);
    }
    let belowQuarter=0;
    for(const [i,r] of wx.reports.entries()){
      if(Number.isFinite(r.visibilityMi) && (r.visibilityMi<.25 || r.visibilityMi===.25 && r.visibilityBelow)){
        const end=Math.min(duration,wx.reports[i+1]?.sec??duration);
        belowQuarter+=Math.max(0,end-Math.max(0,r.sec));
      }
    }
    const low=element.querySelector('.fc-low-time');
    low.textContent='Below ¼ mi · '+Math.round(belowQuarter/60)+' min';
    low.title='Time covered by KSFO reports below one-quarter mile within the six-hour window. A report applies until the next observation.';
    const good=wx.reports.filter(r=>Number.isFinite(r.visibilityMi)),initial=good.findLast(r=>r.sec<=0);
    const records=good.filter(r=>r.sec>0 && r.sec<=duration);
    if(initial)records.unshift({...initial,sec:0});
    const yy=value=>27-24*clamp(value,0,10)/10;
    if(records.length){
      let path='M'+records[0].sec*240/duration+' '+yy(records[0].visibilityMi);
      for(const r of records.slice(1))path+=' H'+r.sec*240/duration+' V'+yy(r.visibilityMi);
      element.querySelector('.fc-vline').setAttribute('d',path+' H240');
    }
    main.querySelector('.fc-panes').append(element);
    const map=element.querySelector('.fc-map'),overlay=element.querySelector('.fc-cloud'),targets=element.querySelector('.fc-traffic');
    const byMinute=Array.from({length:1+Math.ceil(duration/60)},()=>[]);
    for(const track of recording?.tracks||[]){
      if(track.kind!=='aircraft')continue;
      for(const points of track.legs){
        if(!points.length)continue;
        const first=points[0][0],last=points.at(-1)[0],leg={id:track.id,points,first,last};
        for(let i=Math.max(0,Math.floor(first/60));i<=Math.min(byMinute.length-1,Math.floor(last/60));i++)byMinute[i].push(leg);
      }
    }
    const fog=scans.length?createFogAnimation(overlay,scans,wx.frames,wx.bbox,vectors):null;
    return {map,epoch,wx,fog,byMinute,recording,targets,pen:targets.getContext('2d'),base:element.querySelector('.fc-base'),
      count:element.querySelector('.fc-count'),vis:element.querySelector('.fc-reading strong'),
      met:element.querySelector('.fc-met'),scan:element.querySelector('.fc-scan'),runway:element.querySelector('.fc-runway'),marker:element.querySelector('.fc-vnow')};
  }
  const panes=[makePane('Fog at SFO',fogRecording.weather,trafficSource,cloudImages,fogRecording.motion),
    makePane('Clear at SFO',weather,traffic,images,motion)];
  const refs=control('sources').querySelector('div');
  for(const side of panes){
    const row=document.createElement('p');row.append(dateFormat.format(side.epoch)+' · ');
    const links=[['KSFO reports · Iowa Environmental Mesonet',side.wx.sourceURL],
      ['GOES-18 imagery · NOAA',side.wx.frames[0]?.sourceURL],
      ['Recorded ADS-B · adsb.lol (ODbL)',side.recording?.sourceURL]].filter(([,href])=>href);
    links.forEach(([title,href],i)=>{if(i)row.append(' · ');const a=document.createElement('a');a.href=href;a.textContent=title;row.append(a);});
    refs.append(row);
  }

  function resizeCanvas(c,p){
    const w=Math.round(p.width*p.ratio),h=Math.round(p.height*p.ratio);
    if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
    const ctx=c.getContext('2d');ctx.setTransform(p.ratio,0,0,p.ratio,0,0);return ctx;
  }
  function mark(c,name,x,y){
    if(x<3 || x+c.measureText(name).width>projection.width-3 || y<7 || y>projection.height-7)return;
    c.lineWidth=3;c.lineJoin='round';c.strokeStyle='#182021';c.strokeText(name,x,y);
    c.fillStyle='#d0dad7';c.fillText(name,x,y);
  }
  function drawBase(p){
    const c=resizeCanvas(panes[0].base,p),{width,height,scale,xy}=p;
    c.fillStyle='#172629';c.fillRect(0,0,width,height);
    for(const land of landPaths){
      const [x,y]=xy(land.lon,land.lat);
      if(x+land.right*scale<0 || x+land.left*scale>width || y+land.bottom*scale<0 || y+land.top*scale>height)continue;
      c.save();c.translate(x,y);c.scale(scale,scale);c.fillStyle='#303839';c.fill(land.path,'evenodd');
      c.strokeStyle='#526463';c.lineWidth=.8/scale;c.stroke(land.coast);c.restore();
    }
    c.beginPath();
    for(const road of geo.roads)for(let i=0;i<road.length;i++){
      const [x,y]=xy(...road[i]);if(i)c.lineTo(x,y);else c.moveTo(x,y);
    }
    c.strokeStyle='#454e4d';c.lineWidth=.7;c.stroke();
    const other=resizeCanvas(panes[1].base,p);
    other.setTransform(1,0,0,1,0,0);other.drawImage(panes[0].base,0,0);
    // Keep labels in front of clouds and reuse them for both weather layers.
    airframe=document.createElement('canvas');const top=resizeCanvas(airframe,p);
    top.font='500 10px Geist,system-ui,sans-serif';top.textBaseline='middle';
    for(const city of geo.cities){
      if(!['San Francisco','Oakland','San Jose','Half Moon Bay','Palo Alto'].includes(city.name))continue;
      if(width<230 && !['San Francisco','Oakland'].includes(city.name))continue;
      const [x,y]=xy(city.lon,city.lat);
      const left=city.name==='San Francisco'?x-4-top.measureText(city.name).width:x+4;
      mark(top,city.name,left,y-8);
    }
    for(const id of ['SFO','OAK','SJC']){
      const a=airports.get(id);if(!a)continue;
      const [x,y]=xy(a.lon,a.lat);top.beginPath();top.strokeStyle='#b8d7cc';top.lineWidth=1.2;
      for(const strip of a.runways)strip.forEach(([lo,la],index)=>{const pt=xy(lo,la);if(index)top.lineTo(...pt);else top.moveTo(...pt);});
      top.stroke();top.font='600 10px ui-monospace,monospace';mark(top,id,x+6,y+8);
    }
  }
  function updateProjection(){
    const {width,height}=panes[0].map.getBoundingClientRect();if(!width||!height)return;
    const ratio=Math.min(window.devicePixelRatio||1,2),scale=Math.min(width/.94,height/.77)*magnification;
    const xy=(lo,la)=>[width/2+(lo-lon)*scale,height/2+(north-merc(la))*scale];
    projection={width,height,ratio,scale,xy,pose:[width,height,ratio,lon,north,magnification].join('/')};
    drawBase(projection);for(const side of panes)resizeCanvas(side.targets,projection);
    control('in').disabled=magnification>=8;control('out').disabled=magnification<=.5;draw();
  }
  function drawAircraft(side){
    const {width,height,xy}=projection,ctx=side.pen,seen=new Set();
    let airborne=0,surface=0;ctx.clearRect(0,0,width,height);ctx.drawImage(airframe,0,0,width,height);
    for(const leg of side.byMinute[Math.floor(elapsed/60)]||[]){
      if(elapsed<leg.first || elapsed>leg.last || seen.has(leg.id))continue;
      const i=bracket(leg.points,elapsed),a=leg.points[i],b=leg.points[i+1]||a;
      const f=b[0]===a[0]?0:(elapsed-a[0])/(b[0]-a[0]);
      const [x,y]=xy(a[1]+f*(b[1]-a[1]),a[2]+f*(b[2]-a[2]));
      if(x<0 || x>width || y<0 || y>height)continue;
      seen.add(leg.id);
      const ground=(f<.5?a:b)[3]===null;
      if(ground)surface++;else airborne++;
      let bearing=a[5]??b[5];
      if(a[5]!=null && b[5]!=null)bearing=a[5]+f*((b[5]-a[5]+540)%360-180);
      ctx.fillStyle=ground?'#e7b777':'#a1f0d2';ctx.strokeStyle='#182422';ctx.lineWidth=1.5;
      ctx.save();ctx.translate(x,y);
      if(bearing!=null){ctx.rotate(bearing*radians);const s=(width<240?.43:.66)*(ground?.68:1);ctx.scale(s,s);ctx.stroke(silhouette);ctx.fill(silhouette);}
      else{ctx.beginPath();ctx.arc(0,0,ground?1.5:2.1,0,Math.PI*2);ctx.fill();}
      ctx.restore();
    }
    const label=side.recording?airborne+' airborne · '+surface+' on ground in view':'Flight archive unavailable';
    if(side.count.textContent!==label){side.count.textContent=label;side.targets.setAttribute('aria-label',label);}
  }
  function draw(){
    if(!projection)return;
    for(const side of panes){
      const {wx,epoch}=side,index=wx.frames.findLastIndex(frame=>frame.sec<=elapsed);
      const cursor=String(elapsed*240/duration);side.marker.setAttribute('x1',cursor);side.marker.setAttribute('x2',cursor);
      if(side.fog)side.fog(index,elapsed,{...projection,camera:null,visible:clouds.checked});
      drawAircraft(side);
      const report=wx.reports.findLast(r=>r.sec<=elapsed);
      if(side.current!==report || !side.vis.textContent){
        side.current=report;side.vis.textContent=reportedVisibility(report);
        side.met.textContent=report?'KSFO · '+timeFormat.format(epoch+report.sec*1000):'Awaiting KSFO report';
        side.runway.textContent='Runway 28R visual range · '+runwayVisibility(report);
      }
      if(side.index!==index || side.cloudsOn!==clouds.checked){
        side.index=index;side.cloudsOn=clouds.checked;
        const frame=wx.frames[index];
        side.scan.textContent=!clouds.checked?'Cloud layer hidden':!frame?'Awaiting first GOES scan':
          (frame.lowLight?'GOES cloud mask · ':'GOES scan · ')+timeFormat.format(epoch+frame.sec*1000);
        side.scan.title=frame?.lowLight?'In low light the satellite cloud mask and cloud-top heights supply the cloud layer. Visible texture increases after sunrise.':'';
      }
    }
    const text=clockFormat.format(panes[0].epoch+elapsed*1000);
    if(control('clock').lastElementChild.textContent!==text){control('clock').lastElementChild.textContent=text;seek.setAttribute('aria-valuetext',text+' Pacific local time');}
    seek.value=Math.floor(elapsed);
  }
  function setRunning(value){
    running=value;previous=0;cancelAnimationFrame(request);
    play.textContent=value?'Ⅱ':'▶';play.setAttribute('aria-pressed',String(value));
    play.setAttribute('aria-label',value?'Pause both recordings':'Play both recordings');
    if(value){if(elapsed>=duration)elapsed=0;request=requestAnimationFrame(tick);}
  }
  function tick(now){
    if(!running)return;
    if(previous)elapsed=Math.min(duration,elapsed+(now-previous)*rate/1000);
    previous=now;draw();if(elapsed>=duration)setRunning(false);else request=requestAnimationFrame(tick);
  }
  function zoom(factor){
    magnification=clamp(magnification*factor,.5,8);updateProjection();
  }
  play.onclick=()=>setRunning(!running);
  seek.oninput=()=>{setRunning(false);elapsed=+seek.value;draw();};
  speedMenu.onchange=()=>{rate=+speedMenu.value;previous=0;};
  clouds.onchange=draw;
  control('in').onclick=()=>zoom(1.5);control('out').onclick=()=>zoom(1/1.5);
  control('reset').onclick=()=>{lon=startLon;north=startNorth;magnification=1;updateProjection();};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)setRunning(false);});
  for(const {map} of panes){
    let drag=null;
    map.onpointerdown=e=>{if(e.button!==0 || drag)return;drag=[e.clientX,e.clientY,e.pointerId];map.setPointerCapture(e.pointerId);};
    map.onpointermove=e=>{
      if(!drag || e.pointerId!==drag[2])return;
      lon-=(e.clientX-drag[0])/projection.scale;north+=(e.clientY-drag[1])/projection.scale;
      drag=[e.clientX,e.clientY,e.pointerId];updateProjection();
    };
    map.onlostpointercapture=()=>{drag=null;};
    map.onkeydown=e=>{
      const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
      if(!delta)return;e.preventDefault();lon+=delta[0]*60/projection.scale;north+=delta[1]*60/projection.scale;updateProjection();
    };
  }
  new ResizeObserver(updateProjection).observe(panes[0].map);
  updateProjection();
  if(query.get('play')==='1' && !matchMedia('(prefers-reduced-motion: reduce)').matches)setRunning(true);
}
