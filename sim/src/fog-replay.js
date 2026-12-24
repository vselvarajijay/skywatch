function setupRecordingMenu(){
  if(localTraffic){
    const dial=$('pilot-alt').parentElement;
    dial.title=trafficSource.altitudeBasis;dial.querySelector('span').textContent='Est. alt.';
    const tape=root.querySelector('.altitude-tape .tape-title');
    tape.title=trafficSource.altitudeBasis;tape.querySelector('span').textContent='Est. alt.';
  }
  const menu=$('recording');
  menu.value=iadActive?'iad':denseActive?'dense':fogActive?'fog':'bay';
  menu.addEventListener('change',()=>{
    const destination=new URL(location.href),choice=menu.value;
    destination.search=choice==='iad'?'airport=IAD&view=iad-terminal&t=2510':
      choice==='compare'?'recording=fog&compare=clear&airport=SFO&t=0&speed=300'+(denseActive?'&severity=dense':''):
      choice==='dense'?'recording=fog&severity=dense&airport=SFO&view=airport&speed=300':
      choice==='fog'?'recording=fog&airport=SFO&view=airport&speed=300':
      'view=surface&airport=SFO&dimension=3&pitch=55&yaw=26&speed=5';
    location.assign(destination.href);
  });
}

function cloudFrameAt(at){
  if(!fogActive)return Math.min(data.clouds.length-1,Math.floor(at/1800));
  return data.clouds.findLastIndex(frame=>frame.sec<=at);
}
function fogScanLabel(index){
  if(index<0)return 'Awaiting first satellite scan';
  const at=data.clouds[index].sec;
  const date=new Date(Date.parse(fogRecording.weather.startUTC)+at*1000);
  const stamp=date.toLocaleTimeString('en-US',{timeZone:localTimeZone,hour:'numeric',minute:'2-digit'})+' '+localZone;
  const product=data.clouds[index].lowLight?'GOES-18 cloud mask':'GOES-18';
  return product+' · '+stamp+(index<data.clouds.length-1?' · interpolated':' · last scan');
}
let drawFogAnimation=null;
function reportedVisibility(report){
  const token=report?.raw?.match(/\b(M?)(\d+)\/(\d+)SM\b/);
  if(token){
    const fraction=({'1/4':'¼','1/2':'½','3/4':'¾','1/8':'⅛'})[token[2]+'/'+token[3]] || token[2]+'/'+token[3];
    const mixed=report.raw.match(/\s(\d+)\s+\d+\/\d+SM\b/);
    return (token[1]?'<':'')+(mixed?mixed[1]+' ':'')+fraction+' mi';
  }
  return Number.isFinite(report?.visibilityMi)?report.visibilityMi+' mi':'Unreported';
}
function runwayVisibility(report){
  const match=report?.raw?.split(/\sRMK\b/)[0].match(/\bR28R\/([MP]?\d{4})(?:V([MP]?\d{4}))?FT\b/);
  if(!match)return 'Unreported';
  const format=token=>(token.startsWith('M')?'<':token.startsWith('P')?'>':'')+Number(token.replace(/^\D/,'')).toLocaleString('en-US');
  return format(match[1])+(match[2]?'–'+format(match[2]):'')+' ft';
}

// Label the two Bay-side approach thresholds together using the same mapped
// pavement endpoints as the airfield. Draw on the overlay so the bank can
// obscure the pavement without erasing its geographic reference.
function drawFogApproachLabel(){
  if(view!=='fog-profile' || !is3D || !satellite || !showLabels)return;
  const marks=airportDetailCache.get('SFO')?.labels;
  if(!marks)return;
  const left=marks.find(p=>p.kind==='runway' && p.name==='28L');
  const right=marks.find(p=>p.kind==='runway' && p.name==='28R');
  if(!left || !right)return;
  const lon=sfoField.lon+(left.x+right.x)/2;
  const lat=Math.atan(Math.sinh((sfoNorth-(left.y+right.y)/2)*radians))/radians;
  if(!cam.withinDepth(lon,lat))return;
  const [x,y]=cam.project(lon,lat,airfieldElevation('SFO'));
  if(x<5 || x>W-8 || y<16 || y>H-38)return;
  ctx.save();
  ctx.font='550 11px Geist,system-ui,sans-serif';ctx.textBaseline='middle';
  const label='SFO · Runways 28L / 28R',w=ctx.measureText(label).width+12;
  const bx=clamp(x+13,3,W-w-4),by=y+20;
  ctx.lineWidth=1;ctx.strokeStyle='#c6e5dd';ctx.fillStyle='#172622';
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+4,y+10);ctx.lineTo(bx+5,by);ctx.stroke();
  ctx.beginPath();ctx.roundRect(bx,by-8,w,17,4);ctx.fill();
  ctx.fillStyle='#d5e8e0';ctx.fillText(label,bx+6,by+.5);
  ctx.restore();
}

let fogReadoutKey='',fogScaleKey='';
function updateFogPanel(index){
  const reports=fogRecording.weather.reports;
  const current=reports.findLast(r=>r.sec<=time);
  const angled=flightViewMode==='map' && is3D && pitch>6 && satellite;
  const ruler=$('fog-scale');
  ruler.hidden=!angled || pitch<45 || pitch>=88;
  const scaleKey=[centerY,k,pitch].join('/');
  if(!ruler.hidden && scaleKey!==fogScaleKey){
    fogScaleKey=scaleKey;
    const lat=Math.atan(Math.sinh(centerY*radians))/radians;
    const ground=cam.project(centerX,lat,0)[1];
    const perFoot=(ground-cam.project(centerX,lat,1000)[1])/1000;
    const unit=10**Math.floor(Math.log10(32/perFoot));
    const feet=[1,2,5,10].find(n=>n*unit*perFoot>=32)*unit;
    ruler.firstElementChild.style.height=(feet*perFoot)+'px';
    ruler.querySelector('strong').textContent=feet.toLocaleString('en-US')+' ft';
  }
  const pilot=fogRecording.heights?.pilotTops?.findLast(r=>r.sec<=time && time-r.sec<3600);
  const profileOpen=angled && view==='fog-profile';
  const key=[current?.sec,pilot?.sec,index,satellite,angled,profileOpen].join('/');
  $('fog-marker').setAttribute('x1',time*240/recordingSeconds);
  $('fog-marker').setAttribute('x2',time*240/recordingSeconds);
  if(key===fogReadoutKey)return;fogReadoutKey=key;
  $('fog-vis').textContent=reportedVisibility(current);
  const runway=runwayVisibility(current);
  $('fog-runway').hidden=runway==='Unreported';
  $('fog-runway').textContent='Runway 28R visual range · '+runway;
  const condition=current?.raw?.match(/\b(?:FZ|BC|MI|PR)?FG\b/)?'Fog reported':
    current?.raw?.match(/\bBR\b/)?'Mist reported':'Visibility report';
  $('fog-condition').textContent=condition;
  $('fog-key').hidden=!satellite || angled;
  $('fog-depth').hidden=!angled;
  $('fog-profile').textContent=profileOpen?'Reset fog profile':'View fog in 3D';
  const reading=$('fog-pilot');
  reading.hidden=!pilot;
  if(pilot){
    const when=clock(pilot.sec).slice(0,-3)+' '+meridiem(pilot.sec).toLowerCase();
    reading.textContent='Pilot-reported cloud top · '+pilot.topFt+' ft at '+when;
    reading.href='https://mesonet.agron.iastate.edu/p.php?pid='+encodeURIComponent(pilot.product);
    reading.title=pilot.raw;
  }
  $('fog-scan').textContent=satellite?fogScanLabel(index):'Satellite layer hidden';
}
function setupFogInterface(){
  root.dataset.recording='fog';
  const layer=document.createElement('canvas');
  layer.id='bf-fog-layer';layer.setAttribute('aria-hidden','true');base.after(layer);
  const bounds=fogRecording.weather.bbox;
  const volume=createFogVolume(bounds,fogRecording.weather,fogRecording.heights);
  drawFogAnimation=createFogAnimation(layer,cloudImages,data.clouds,bounds,fogRecording.motion,volume);
  $('speed').append(new Option('300×','300'));
  const start=new Date(fogRecording.weather.startUTC);
  const day=start.toLocaleDateString('en-US',{timeZone:localTimeZone,month:'long',day:'numeric',year:'numeric'});
  document.title='SFO fog replay · '+day+' · OpenFlightPath';
  $('region-name').textContent='San Francisco Bay';
  const date=root.querySelector('.at-byline time');
  date.dateTime=fogRecording.weather.startUTC.slice(0,10);date.textContent=day;
  $('local-window').textContent='7 am–1 pm PST';
  $('fog-panel').hidden=$('fog-sources').hidden=false;
  if(denseActive)$('fog-compare-link').href+='&severity=dense';
  $('fog-compare-link').addEventListener('click',event=>{
    const link=new URL(event.currentTarget.href);
    link.searchParams.set('t',Math.round(time));link.searchParams.set('speed',speed);
    if(playing)link.searchParams.set('play','1');else link.searchParams.delete('play');
    event.currentTarget.href=link;
  });
  $('fog-profile').addEventListener('click',()=>{
    selectCity('fog-profile');save();
    canvas.scrollIntoView({block:'nearest',behavior:'instant'});
  });
  $('layers').querySelector('label').lastChild.textContent=' Clouds and fog';
  $('coverage').textContent='The fog recording covers SFO surface activity and airborne reports within 30 nautical miles from 7 am to 1 pm '+localZone+' on '+day+'.';
  $('ground-method').textContent=data.surfaceNote;
  root.querySelector('.flight-movements > .flight-meta').textContent='Since 7 am';
  root.querySelector('.at-nav a[download]').href='data/build/'+(denseActive?'dense':'fog')+'-traffic.json.gz';
  $('fog-flight-source').href=fogRecording.trafficSource;
  $('fog-pilot-source').href=fogRecording.heights.pilotSourceURL;
  const ticks=root.querySelector('.at-ticks');
  ticks.replaceChildren(...Array.from({length:7},(_,hour)=>{
    const label=document.createElement('span');label.textContent=(startHour+hour)%12===0?'12 pm':((startHour+hour)%12)+' '+meridiem(hour*3600).toLowerCase();return label;
  }));
  const dataPoints=fogRecording.weather.reports.filter(r=>Number.isFinite(r.visibilityMi));
  const initial=dataPoints.findLast(r=>r.sec<=0),inside=dataPoints.filter(r=>r.sec>0 && r.sec<=recordingSeconds);
  const series=initial?[{...initial,sec:0},...inside]:inside;
  const y=vis=>36-34*clamp(vis/10,0,1);
  if(series.length){
    let path='M'+(240*series[0].sec/recordingSeconds)+' '+y(series[0].visibilityMi);
    for(const r of series.slice(1))path+=' H'+(240*r.sec/recordingSeconds)+' V'+y(r.visibilityMi);
    path+=' H240';$('fog-line').setAttribute('d',path);
  }
  const observed=dataPoints.filter(r=>r.sec>=0 && r.sec<=recordingSeconds);
  const minimum=observed.find(r=>/\bM1\/4SM\b/.test(r.raw)) ||
    observed.reduce((min,r)=>!min || r.visibilityMi<min.visibilityMi?r:min,null);
  const clearing=observed.find(r=>r.sec>(minimum?.sec??0) && r.visibilityMi>=6);
  const improving=observed.find(r=>r.sec>(minimum?.sec??0) && r.visibilityMi>=1);
  const returning=observed.find(r=>improving && r.sec>improving.sec && r.visibilityMi<=.5 && /\bFG\b/.test(r.raw));
  const best=observed.find(r=>r.sec>=(clearing?.sec??minimum?.sec??0) && r.visibilityMi>=10);
  const jumps=$('fog-jumps');
  const firstPilot=fogRecording.heights.pilotTops.find(p=>p.sec>=0 && p.sec<=recordingSeconds);
  const events=[...new Set([minimum,returning,clearing,best,firstPilot].filter(Boolean))].sort((a,b)=>a.sec-b.sec);
  for(const report of events){
    const b=$('fog-action').content.firstElementChild.cloneNode(true);
    const value=report===firstPilot?report.topFt+' ft top':reportedVisibility(report);
    const when=clock(report.sec).slice(0,-3)+' '+meridiem(report.sec).toLowerCase();
    b.textContent=value+' · '+when;b.title='Seek to the '+when+' SFO report';
    b.addEventListener('click',()=>{setPlay(false);time=report.sec;draw();save();});jumps.append(b);
  }
}
