// Airport surface maps share the regional replay clock and projection.
const groundByAirport = new Map();
for (const track of groundTracks) {
  let bucket = groundByAirport.get(track.airport);
  if (!bucket) groundByAirport.set(track.airport, bucket = []);
  for (const segment of track.segments) {
    if (!segment.length) continue;
    const points = segment.map(([sec,lat,lon,speed,heading]) => [sec,lat*10000,lon*10000,0,speed,heading]);
    bucket.push({airportId:track.airport,id:track.id, reg:track.registration, type:track.type, callsigns:track.callsigns,
      kind:track.kind, category:track.category, points, start:points[0][0], end:points.at(-1)[0]});
  }
}
const roundRectVehicle = new Path2D('M-3.5 -5.5 H3.5 L4 -3.5 V4.5 Q4 5.5 3 5.5 H-3 Q-4 5.5 -4 4.5 V-3.5 Z');
const unknownSymbol = new Path2D('M0 -5 L5 0 0 5 -5 0 Z');
const groundColors = {aircraft:'#e6b36c',vehicle:'#b4b0ee',unknown:'#c4c4c4',stopped:'#c1aa89'};
function trafficKind(segment,profile){
  if(segment.kind==='vehicle')return 'Ground vehicle';
  if(segment.kind==='unknown')return 'Unclassified target';
  const category=(profile || getAircraftProfile(segment,time)).aircraftClass;
  return (segment.kind?'Ground ':'Airborne ')+(category?.toLowerCase() || 'aircraft');
}
const isMoving = p => p.speed!=null && p.speed>1;
const groundColor = p => p.segment.kind==='aircraft' && p.speed!=null && !isMoving(p) ? groundColors.stopped : groundColors[p.segment.kind];
const operatorNames = {
  UAL:'United Airlines',SWA:'Southwest Airlines',AAL:'American Airlines',DAL:'Delta Air Lines',
  ASA:'Alaska Airlines',SKW:'SkyWest Airlines',FFT:'Frontier Airlines',JBU:'JetBlue Airways',
  ACA:'Air Canada',BAW:'British Airways',DLH:'Lufthansa',AFR:'Air France',KLM:'KLM',
  CPA:'Cathay Pacific',SIA:'Singapore Airlines',ANA:'All Nippon Airways',JAL:'Japan Airlines',
  HAL:'Hawaiian Airlines',FDX:'FedEx Express',UPS:'UPS Airlines',AMX:'Aeroméxico'
};
function trafficLabel(segment){
  return segment.callsigns[bracket(segment.callsigns,time)]?.[1] || segment.reg || segment.id.toUpperCase();
}
function identity(p) {
  const s=p.segment;
  return {label:trafficLabel(s),operator:flightOperatorAt(s,time)?.name};
}
let zoom=1, panX=0, panY=0, baseScale=1, inspectKey='', airportUiKey='';
function fitGround(){if(iadActive)clearIadLounge();resetMapOrbit();stopAircraftFollow(true);clearAirportFlightReference();zoom=1;panX=0;panY=0;focusedGate='';}
function airportCamera() {
  const box=layouts.airports[airport.id]?.bbox;
  let w=.038,h=.043,lon=airport.lon,cy=merc(airport.lat);
  if(box?.length===4 && box.every(Number.isFinite)){
    lon=(box[0]+box[2])/2; cy=(merc(box[3])+merc(box[1]))/2;
    w=Math.max(.010,box[2]-box[0]);h=Math.max(.012,merc(box[3])-merc(box[1]));
  }
  if(iadActive && is3D){
    const a=yaw*radians,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
    const across=w*c+h*s,along=(h*c+w*s)*Math.max(.40,Math.cos(pitch*radians));
    baseScale=Math.min(W/(across*1.18),H/(along*1.28));
  }else baseScale=Math.min(W/(w*1.20),H/(h*1.35));
  centerX=lon+panX;centerY=cy+panY;k=baseScale*zoom;
}
function minZoom(){return Math.min(W/2.8,H/3.1)/baseScale;}
function maxZoom(){
  if(iadActive && view==='surface')return Math.min(W/22,H/16,34)*iadMetresPerDegree/baseScale;
  if(iadActive || (view==='surface' && airport.id==='SFO'))return Math.min(W/.0016,H/.00185)/baseScale;
  return Math.min(W/.0038,H/.0042)/baseScale;
}
function changeZoom(value,x=W/2,y=H/2) {
  resetMapOrbit();cancelAirportFlight();
  const next=clamp(value,minZoom(),maxZoom());
  if(next===zoom)return;
  const oldK=baseScale*zoom, factor=1-zoom/next;
  const [dx,dy]=cam?cam.groundDelta(x-W/2,y-cam.pivotY):[(x-W/2)/oldK,(H/2-y)/oldK];
  panX+=dx*factor;panY+=dy*factor;
  zoom=next;draw();
}
function paintTrafficTag(point,name,value=''){
  const nameWidth=ctx.measureText(name).width;
  const w=Math.ceil(nameWidth+(value?7+ctx.measureText(value).width:0))+12,h=17;
  const gap=Math.max(9,(point.modelHit?.size??0)*.48);
  const right=point.x+gap,left=point.x-gap-w,above=point.y-16,below=point.y+4;
  for(const [x,y] of [[right,above],[left,above],[right,below],[left,below]]){
    const overlaps=([l,t,r,b])=>x<r+2 && x+w>l-2 && y<b+1 && y+h>t-1;
    if(x<3 || x+w>W-3 || y<3 || y+h>H-3)continue;
    if((!promoMap && (overlaps([0,0,155,46]) || overlaps([W-58,H/2-70,W,H/2+70]))) ||
       (towerLabelBox && overlaps(towerLabelBox)) || trafficPickBoxes.some(tag=>overlaps(tag.bounds)))continue;
    if(hit.some(other=>{
      if(other===point)return false;
      const r=Math.max(6,(other.modelHit?.size??0)*.38);
      return other.x+r>x && other.x-r<x+w && other.y+r>y && other.y-r<y+h;
    }))continue;
    const box=[x,y,x+w,y+h];registerTrafficLabel(box,point);
    ctx.save();ctx.globalAlpha=point.alpha;
    ctx.fillStyle=palette.panel;ctx.beginPath();ctx.roundRect(x,y,w,h,4);ctx.fill();
    ctx.fillStyle=trafficColor(point);ctx.fillText(name,x+6,y+h/2);
    if(value){ctx.fillStyle='#bdccc9';ctx.fillText(value,x+nameWidth+13,y+h/2);}
    ctx.restore();return true;
  }
  return false;
}

function drawGroundLabels(list){
  const rows=list.filter(p=>p.status!=='lastSeen' && (p.segment.id===selected || (isMoving(p) && (p.segment.kind==='vehicle'||p.segment.kind==='aircraft'))));
  rows.sort((a,b)=>Number(b.segment.id===selected)-Number(a.segment.id===selected) || Number(b.segment.kind==='vehicle')-Number(a.segment.kind==='vehicle') || (b.speed||0)-(a.speed||0));
  ctx.font='600 10px Geist,system-ui,sans-serif';ctx.textBaseline='middle';ctx.textAlign='left';
  let count=0;
  for(const p of rows){
    if(count>=(W<550?3:6))break;
    if(paintTrafficTag(p,trafficLabel(p.segment)))count++;
  }
}
let inspectMenuOpen=false;
let inspectSnapshot=new Map();
const inspectOptions=new Map();
const inspectMenu=$('inspect');
inspectMenu.addEventListener('pointerdown',()=>{inspectMenuOpen=true;});
inspectMenu.addEventListener('keydown',event=>{
  if(['ArrowDown','ArrowUp',' '].includes(event.key))inspectMenuOpen=true;
  if(event.key==='Escape')inspectMenuOpen=false;
});
inspectMenu.addEventListener('blur',()=>{inspectMenuOpen=false;});
for(const id of ['zoom','ground-key','surface-tools','air-key','layers']) $(id).hidden=false;
canvas.classList.add('is-ground');
const zoomInButton=$('zoom-in'),zoomOutButton=$('zoom-out');
function groundUI(visible){
  const atMax=zoom>=maxZoom()-.000001,atMin=zoom<=minZoom()+.000001;
  if(zoomInButton.disabled!==atMax)zoomInButton.disabled=atMax;
  if(zoomOutButton.disabled!==atMin)zoomOutButton.disabled=atMin;
  const id=airport.id;
  if(airportUiKey!==id){
    const all=groundByAirport.get(id)||[], kinds={aircraft:new Set(),vehicle:new Set(),unknown:new Set()};
    for(const s of all)kinds[s.kind].add(s.id);
    const source=layouts.airports[id]?.source;
    $('surface-summary').textContent=id+' · Surface records in '+(recordingSeconds/3600)+' hours: '+kinds.aircraft.size+' aircraft, '+kinds.vehicle.size+' identified vehicles'+(kinds.unknown.size?', '+kinds.unknown.size+' unclassified':'')+'.'+(source && source!=='none'?' Layout: '+source+'.':'');
    airportUiKey=id;
  }
  if(inspectMenuOpen)return;
  let changed=inspectKey!==id || inspectOptions.size!==visible.length;
  for(const point of visible){
    const segment=point.segment,label=trafficLabel(segment);
    let row=inspectOptions.get(segment.id);
    if(!row){
      row={option:new Option('',segment.id)};
      inspectOptions.set(segment.id,row);
    }
    if(row.label!==label || row.segment!==segment){
      row.label=label;row.kind=segment.kind;row.segment=segment;
      row.option.text=label+' · '+trafficKind(segment);
      changed=true;
    }
  }
  if(changed){
    inspectSnapshot=new Map(visible.map(point=>[point.segment.id,point]));
    for(const [track,row] of inspectOptions){
      if(inspectSnapshot.has(track))continue;
      row.option.remove();
      inspectOptions.delete(track);
    }
    // Reconcile in display order. A single arrival or departure should only
    // insert or remove that option, even in the regional view.
    let next=inspectMenu.firstChild.nextSibling;
    const rows=visible.map(p=>inspectOptions.get(p.segment.id));
    rows.sort((a,b)=>Number(b.kind==='vehicle')-Number(a.kind==='vehicle') || a.label.localeCompare(b.label));
    for(const row of rows){
      if(row.option===next)next=next.nextSibling;
      else inspectMenu.insertBefore(row.option,next);
    }
    inspectKey=id;
  }
  const choice=inspectOptions.get(selected)?.option.index ?? 0;
  if(inspectMenu.selectedIndex!==choice)inspectMenu.selectedIndex=choice;
}

function drawGroundBadges(list){
  const groups=new Map();
  for(const p of list) if(p.segment.kind && inView(p.x,p.y)){
    const id=p.segment.airportId;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(p);
  }
  const placed=[[0,0,W<550?175:225,76],[W-56,0,W,160],[0,H-42,98,H],...trafficPickBoxes.map(tag=>tag.bounds)];
  if(is3D)for(const {bounds,anchor} of orbitLabels)if(anchor.kind==='airport')placed.push(bounds);
  ctx.font='600 10px Geist,system-ui,sans-serif';ctx.textBaseline='middle';ctx.textAlign='left';
  for(const [id,points] of [...groups].sort((a,b)=>b[1].length-a[1].length)){
    const a=airports.get(id);
    if(!a)continue;
    const [x,y]=projectTrack(a.lon,a.lat,airfieldElevation(id));
    const label=points.length+' ground',w=ctx.measureText(label).width;
    for(const [dx,dy] of [[12,14],[12,-18],[-w-12,14]]){
      const left=x+dx,top=y+dy,box=[left-5,top-8,left+w+5,top+8];
      if(!inView(box[0],box[1],-2)||!inView(box[2],box[3],-2)||placed.some(r=>box[0]<r[2]&&box[2]>r[0]&&box[1]<r[3]&&box[3]>r[1]))continue;
      ctx.fillStyle=palette.panel;ctx.beginPath();ctx.roundRect(box[0],box[1],w+10,16,4);ctx.fill();
      ctx.fillStyle=groundColors.aircraft;ctx.fillText(label,left,top);
      trafficPickBoxes.push({bounds:box,points,field:id});placed.push(box);break;
    }
  }
}
