const cockpitPanel=$('cockpit-instruments');
const cockpitNumbers=Object.fromEntries(['gs','alt','track','vs','pitch','bank'].map(key=>[key,$('cockpit-'+key)]));
const cockpitScales=[$('gs-scale'),$('alt-scale'),$('track-ribbon')].map(canvas=>({
  canvas,ctx:canvas.getContext('2d'),width:0,height:0,previous:undefined
}));
let cockpitLayoutKey='',cockpitInstrumentBounds=[],cockpitLabelBounds=[];

function sizeCockpitDisplay(width,height){
  const gapNotice=$('camera-gap');
  const deck=flightInstrumentStyle==='deck';
  const key=[width,height,pixelRatio,gapNotice.hidden,deck].join('|');
  if(key===cockpitLayoutKey)return;
  cockpitLayoutKey=key;
  const origin=cockpitPanel.getBoundingClientRect();
  for(const scale of cockpitScales){
    const rect=scale.canvas.getBoundingClientRect();
    scale.width=rect.width;scale.height=rect.height;
    scale.canvas.width=Math.max(1,Math.round(rect.width*pixelRatio));
    scale.canvas.height=Math.max(1,Math.round(rect.height*pixelRatio));
    scale.ctx.setTransform(scale.canvas.width/(rect.width || 1),0,0,scale.canvas.height/(rect.height || 1),0,0);
    scale.previous=undefined;
  }
  const panels=deck?[]:[...cockpitPanel.querySelectorAll('.cockpit-track,.cockpit-tape,.cockpit-dynamics')];
  if(!gapNotice.hidden)panels.push(gapNotice);
  cockpitInstrumentBounds=panels.map(el=>{
    const r=el.getBoundingClientRect();
    return [r.left-origin.left,r.top-origin.top,r.right-origin.left,r.bottom-origin.top];
  });
  if(deck)cockpitInstrumentBounds.push([0,height-flightDeckHeight(height),width,height]);
  if(!deck && width>=820 && height>=430){
    const reach=Math.min(width*.29,310),y=height*.49+86;
    cockpitInstrumentBounds.push([width/2-reach-6,y,width/2-reach+110,y+36],[width/2+reach-98,y,width/2+reach+28,y+54]);
  }
  // The windshield's fixed aircraft reference stays visible through a turn.
  // Symbols directly ahead are still selectable underneath it.
  cockpitLabelBounds=[...cockpitInstrumentBounds,[width/2-21,height/2-3,width/2+21,height/2+6]];
}

function paintCockpitScale(scale,value,type){
  const {ctx:c,width:w,height:h}=scale;
  // The fractional value moves the ticks between the numbered divisions.
  if(value===scale.previous)return;
  scale.previous=value;c.clearRect(0,0,w,h);
  if(!Number.isFinite(value) || !w || !h)return;
  const track=type==='track',speed=type==='gs';
  const minor=track || speed?5:20,major=type==='alt'?100:10;
  const step=track?(w<175?17:24):speed?(h<100?9:13):(h<100?5:7.5);
  const half=(track?w:h)/2;
  const first=Math.ceil((value-half*minor/step)/minor)*minor;
  const last=Math.floor((value+half*minor/step)/minor)*minor;
  c.lineWidth=1.3;c.lineJoin='round';
  // Outline each mark so it reads against a bright sky as well as terrain.
  const mark=(text,x,y)=>{c.save();c.strokeStyle='#01120ab8';c.lineWidth=3;c.strokeText(text,x,y);c.restore();c.fillText(text,x,y);};
  c.font=(w<70?'600 9':'600 11')+'px ui-monospace,monospace';c.textBaseline='middle';
  c.textAlign=track?'center':speed?'right':'left';
  for(let tick=first;tick<=last;tick+=minor){
    if(speed && tick<0)continue;
    const delta=(tick-value)*step/minor,marked=tick%major===0;
    const pos=half+(track?delta:-delta);
    c.globalAlpha=Math.min(1,(half-Math.abs(delta)+5)/13);
    c.strokeStyle='#86ffb9';c.fillStyle='#a5ffcb';c.beginPath();
    if(track){
      c.moveTo(pos,0);c.lineTo(pos,marked?8:4);
      if(marked && pos>12 && pos<w-12){
        const heading=((tick%360)+360)%360;
        const name=heading%90===0?['N','E','S','W'][heading/90]:String(heading).padStart(3,'0');
        mark(name,pos,h-7);
      }
    }else{
      const edge=speed?w:0, direction=speed?-1:1;
      c.moveTo(edge,pos);c.lineTo(edge+direction*(marked?10:5),pos);
      if(marked && Math.abs(delta)>(h<100?15:19))mark(String(tick),edge+direction*14,pos);
    }
    c.save();c.strokeStyle='#01120a8c';c.lineWidth=3.4;c.stroke();c.restore();c.stroke();
  }
  c.globalAlpha=1;
  if(track){
    c.fillStyle='#b6f5d9';c.beginPath();c.moveTo(w/2-3,0);c.lineTo(w/2+3,0);c.lineTo(w/2,5);c.closePath();c.fill();
  }
}

function updateCockpitDisplay(readings){
  const {speed,altitude,course,verticalSpeed,pitch,bank}=readings;
  const dash='—';
  const signed=(n,digits)=> (n<0?'−':n>0?'+':'')+Math.abs(n).toFixed(digits);
  const roundedBank=Math.round(Math.abs(bank));
  const numbers={
    gs:Number.isFinite(speed)?String(Math.round(speed)):dash,
    alt:Number.isFinite(altitude)?detailNumber.format(altitude):dash,
    track:Number.isFinite(course)?String((Math.round(course)+360)%360).padStart(3,'0'):dash,
    vs:Number.isFinite(verticalSpeed)?signed(Math.round(verticalSpeed/10)*10,0):dash,
    pitch:Number.isFinite(pitch)?signed(Math.round(pitch*10)/10,1)+'°':dash,
    bank:Number.isFinite(bank)?roundedBank+'°'+(roundedBank?(bank<0?' L':' R'):''):dash
  };
  for(const key of Object.keys(numbers)){
    if(cockpitNumbers[key].textContent!==numbers[key])cockpitNumbers[key].textContent=numbers[key];
  }
  paintCockpitScale(cockpitScales[0],speed,'gs');
  paintCockpitScale(cockpitScales[1],altitude,'alt');
  paintCockpitScale(cockpitScales[2],course,'track');
}

function cockpitInstrumentsCover(x,y){
  return cockpitInstrumentBounds.some(b=>x>=b[0] && y>=b[1] && x<=b[2] && y<=b[3]);
}
