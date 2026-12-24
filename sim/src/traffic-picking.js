// Labels are recorded in paint order, in CSS pixels just like the traffic symbols.
const trafficPickBoxes=[];
function registerTrafficLabel(bounds,point){
  trafficPickBoxes.push({bounds,point});
}

const trafficPicker=document.createElement('dialog');
trafficPicker.id='bf-traffic-picker';
trafficPicker.setAttribute('aria-labelledby','bf-picker-title');
trafficPicker.innerHTML='<header><h2 id="bf-picker-title"></h2><button type="button" class="picker-close" aria-label="Close traffic choices">×</button></header><div class="picker-options"></div>';
root.append(trafficPicker);
const pickerList=trafficPicker.querySelector('.picker-options');
let pickerResume=false;

function chooseMapTraffic(point){
  selectTraffic(point);lastUiTime=-1;draw();save();
}
function showTrafficChoices(points,x,y,title){
  if(!points.length)return;
  if(points.length===1){chooseMapTraffic(points[0]);return;}
  pickerResume=playing;
  if(playing)setPlay(false);
  $('picker-title').textContent=title;
  const rows=document.createDocumentFragment();
  for(const point of points){
    const button=document.createElement('button'),name=document.createElement('strong'),meta=document.createElement('span');
    button.type='button';
    name.textContent=identity(point).label;
    if(point.segment.kind){
      meta.textContent=trafficKind(point.segment);
    }else{
      const altitude=Number.isFinite(point.alt)?Math.round(point.alt).toLocaleString('en-US')+' ft':'';
      meta.textContent=[getAircraftProfile(point.segment,time).aircraftClass,altitude].filter(Boolean).join(' · ') || 'Airborne';
    }
    button.append(name,meta);rows.append(button);
    button.addEventListener('click',()=>{
      trafficPicker.close();chooseMapTraffic(point);
    });
  }
  pickerList.replaceChildren(rows);
  pickerList.scrollTop=0;
  trafficPicker.showModal();
  const box=trafficPicker.getBoundingClientRect(),map=canvas.getBoundingClientRect();
  const mapLeft=Math.max(8,map.left+6),mapRight=Math.min(innerWidth-8,map.right-6);
  const mapTop=Math.max(8,map.top+6),mapBottom=Math.min(innerHeight-8,map.bottom-6);
  trafficPicker.style.left=clamp(map.left+x+8,mapLeft,Math.max(mapLeft,mapRight-box.width))+'px';
  trafficPicker.style.top=clamp(map.top+y+8,mapTop,Math.max(mapTop,mapBottom-box.height))+'px';
  pickerList.firstElementChild.focus({preventScroll:true});
}
trafficPicker.querySelector('.picker-close').addEventListener('click',()=>trafficPicker.close());
trafficPicker.addEventListener('click',event=>{
  if(event.target!==trafficPicker)return;
  const box=trafficPicker.getBoundingClientRect();
  if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom)trafficPicker.close();
});
trafficPicker.addEventListener('close',()=>{
  if(pickerResume && !document.hidden)setPlay(true);
  pickerResume=false;
});
pickerList.addEventListener('keydown',event=>{
  const current=document.activeElement;
  let target;
  if(event.key==='ArrowDown')target=current.nextElementSibling || pickerList.firstElementChild;
  else if(event.key==='ArrowUp')target=current.previousElementSibling || pickerList.lastElementChild;
  else if(event.key==='Home')target=pickerList.firstElementChild;
  else if(event.key==='End')target=pickerList.lastElementChild;
  else return;
  event.preventDefault();target.focus();
});

function mapTrafficTarget(x,y,touch){
  for(let i=trafficPickBoxes.length-1;i>=0;i--){
    const {bounds,point,points,field}=trafficPickBoxes[i];
    if(x<bounds[0] || x>bounds[2] || y<bounds[1] || y>bounds[3])continue;
    return point?{points:[point]}:{points,title:field+' ground traffic'};
  }
  const radius=touch?21:12;
  const nearby=hit.map(point=>({point,distance:Math.hypot(point.x-x,point.y-y)}))
    .filter(item=>item.distance<=radius || mapAirframeContains(item.point,x,y)).sort((a,b)=>a.distance-b.distance);
  if(!nearby.length)return null;
  // Give genuinely overlapping symbols a choice, while a click right on a
  // distinct symbol still selects it with a single gesture.
  const nearest=nearby[0].distance;
  const overlap=nearby.filter(item=>item.distance<=nearest+(touch?6:2.5));
  return {points:overlap.map(item=>item.point),title:'Choose a track'};
}

// Resolve the target on first contact. At 120× a jet can travel through the
// entire hit radius between pointerdown and click, especially at field zoom.
let pressedTraffic=null;
canvas.addEventListener('pointerdown',event=>{
  pressedTraffic=null;
  if(event.button!==0 || !event.isPrimary)return;
  const box=canvas.getBoundingClientRect(),x=event.clientX-box.left,y=event.clientY-box.top;
  const touch=event.pointerType==='touch' || matchMedia('(pointer: coarse)').matches;
  pressedTraffic={x,y,target:mapTrafficTarget(x,y,touch)};
});
canvas.addEventListener('pointercancel',()=>{pressedTraffic=null;});
function pickMapTraffic(x,y,touch){
  const pressed=pressedTraffic;
  pressedTraffic=null;
  const target=pressed && Math.hypot(pressed.x-x,pressed.y-y)<4 ? pressed.target : mapTrafficTarget(x,y,touch);
  if(!target)return false;
  showTrafficChoices(target.points,x,y,target.title);
  return true;
}
