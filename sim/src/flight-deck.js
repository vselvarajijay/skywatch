// Glass flight deck: primary flight display, navigation display with terrain
// and traffic, and a vertical profile. Everything shown is recorded, computed
// from recorded positions, or marked as an estimate.
const flightDeckColors={bezel:'#0b0e11',screen:'#04070a',ink:'#e9eef0',dim:'#8b979d',cyan:'#5fe3ff',green:'#6dfc9c',magenta:'#ff6be0',amber:'#ffb648',sky:'#2277c4',earth:'#76502b'};
const flightDeckTerrain={canvas:document.createElement('canvas'),key:''};
function flightDeckHeight(H){return Math.round(clamp(H*.38,150,350));}

function flightDeckText(c,text,x,y,size=11,color=flightDeckColors.ink,align='left'){
  c.font='600 '+size+'px ui-monospace,SFMono-Regular,Menlo,monospace';c.textAlign=align;c.textBaseline='middle';c.fillStyle=color;c.fillText(text,x,y);
}
function flightDeckTape(c,x,y,w,h,value,{minor,major,pixels,right,digits}){
  const {ink,dim}=flightDeckColors;
  c.save();c.beginPath();c.rect(x,y,w,h);c.clip();c.fillStyle='#46525c66';c.fillRect(x,y,w,h);
  const mid=y+h/2;
  if(Number.isFinite(value)){
    const half=h/2*minor/pixels;
    c.strokeStyle=ink;c.lineWidth=1;c.beginPath();
    for(let t=Math.ceil((value-half)/minor)*minor;t<=value+half;t+=minor){
      if(!right && t<0)continue;
      const ty=mid-(t-value)*pixels/minor,long=t%major===0,edge=right?x:x+w,d=right?1:-1;
      c.moveTo(edge,ty);c.lineTo(edge+d*(long?7:4),ty);
      if(long)flightDeckText(c,String(t),edge+d*10,ty,Math.max(8,h*.055),ink,right?'left':'right');
    }
    c.stroke();
  }
  c.restore();
  const bh=Math.max(17,h*.13);
  c.fillStyle='#000';c.strokeStyle=ink;c.lineWidth=1.2;c.beginPath();c.rect(x-1,mid-bh/2,w+2,bh);c.fill();c.stroke();
  flightDeckText(c,Number.isFinite(value)?digits(value):'—',x+w/2,mid+.5,Math.max(11,h*.082),Number.isFinite(value)?ink:dim,'center');
}
function paintDeckPrimary(c,w,h,readings,derived,air){
  const {ink,green,magenta,amber,dim,cyan,sky,earth}=flightDeckColors;
  const tape=Math.min(w*.17,h*.2),ax=tape+w*.045,aw=w-2*ax-w*.05,ay=h*.10,ah=h*.68,cx=ax+aw/2,cy=ay+ah/2;
  c.save();c.beginPath();c.roundRect(ax,ay,aw,ah,5);c.clip();
  if(readings.attitudeValid){
    const scale=ah/42;
    c.translate(cx,cy);c.rotate(-readings.bank*radians);
    const y0=readings.pitch*scale;
    c.fillStyle=sky;c.fillRect(-w,-h*2,2*w,h*2+y0);c.fillStyle=earth;c.fillRect(-w,y0,2*w,h*2);
    c.strokeStyle='#fff';c.lineWidth=1.3;c.beginPath();c.moveTo(-w,y0);c.lineTo(w,y0);
    for(let e=-30;e<=30;e+=5){if(!e)continue;const y=y0-e*scale,l=e%10?aw*.07:aw*.16;c.moveTo(-l,y);c.lineTo(l,y);if(e%10===0)flightDeckText(c,String(Math.abs(e)),l+5,y,Math.max(8,h*.04));}
    c.stroke();
  }else{
    c.fillStyle='#0c1318';c.fillRect(ax,ay,aw,ah);
    flightDeckText(c,readings.airborne?'ATT NO DATA':'ON GROUND',cx,cy-ah*.2,Math.max(10,h*.055),readings.airborne?amber:ink,'center');
  }
  c.restore();
  if(readings.attitudeValid){
    const r=ah*.44;c.strokeStyle='#fff';c.lineWidth=1.2;c.beginPath();
    for(const d of [-45,-30,-20,-10,0,10,20,30,45]){const a=d*radians,o=r+(d%30?3:6);c.moveTo(cx+Math.sin(a)*r,cy-Math.cos(a)*r);c.lineTo(cx+Math.sin(a)*o,cy-Math.cos(a)*o);}
    c.stroke();
    c.save();c.translate(cx,cy);c.rotate(-readings.bank*radians);c.fillStyle='#fff';c.beginPath();c.moveTo(0,-r+1);c.lineTo(4,-r+8);c.lineTo(-4,-r+8);c.fill();c.restore();
  }
  c.beginPath();
  for(const s of [-1,1]){c.moveTo(cx+s*aw*.34,cy);c.lineTo(cx+s*aw*.13,cy);c.lineTo(cx+s*aw*.13,cy+7);}
  c.strokeStyle='#fff';c.lineWidth=5;c.stroke();c.strokeStyle='#05080a';c.lineWidth=3;c.stroke();
  c.fillStyle='#05080a';c.strokeStyle='#fff';c.lineWidth=1;c.fillRect(cx-3,cy-3,6,6);c.strokeRect(cx-3,cy-3,6,6);
  flightDeckTape(c,4,ay,tape,ah,readings.speed,{minor:10,major:20,pixels:ah*.075,right:false,digits:v=>String(Math.round(v))});
  flightDeckTape(c,ax+aw+w*.045,ay,tape*1.05,ah,readings.altitude,{minor:100,major:200,pixels:ah*.09,right:true,digits:v=>String(Math.round(v))});
  // Vertical speed needle.
  const vx=w-w*.055,vs=readings.verticalSpeed,vy=v=>cy-Math.sign(v)*Math.sqrt(Math.min(1,Math.abs(v)/4000))*ah*.42;
  c.strokeStyle=dim;c.lineWidth=1;c.beginPath();for(const v of [-4000,-2000,-1000,0,1000,2000,4000]){c.moveTo(vx,vy(v));c.lineTo(vx+6,vy(v));}c.stroke();
  if(Number.isFinite(vs)){c.strokeStyle=green;c.lineWidth=2.2;c.beginPath();c.moveTo(w-1,cy);c.lineTo(vx+1,vy(vs));c.stroke();}
  const small=Math.max(8,h*.045);
  flightDeckText(c,'GS',6,ay*.5,small,cyan);flightDeckText(c,localTraffic?'EST ALT':'REP ALT',w-6,ay*.5,small,cyan,'right');
  flightDeckText(c,'ATT EST',cx,ay*.5,small,dim,'center');
  const a=derived.approach;
  if(a && readings.airborne){
    const x=ax+aw-9,dot=ah*.11,off=clamp((a.glide-3)/.35,-2.3,2.3)*dot;
    c.strokeStyle='#fff';c.lineWidth=1;for(const i of [-2,-1,1,2]){c.beginPath();c.arc(x,cy+i*dot,2.2,0,7);c.stroke();}
    c.fillStyle=magenta;c.beginPath();c.moveTo(x,cy+off-6);c.lineTo(x+5,cy+off);c.lineTo(x,cy+off+6);c.lineTo(x-5,cy+off);c.fill();
  }
  // Track strip.
  const hy=ay+ah+h*.045,hh=h*.12;
  c.save();c.beginPath();c.rect(ax,hy,aw,hh);c.clip();c.fillStyle='#46525c66';c.fillRect(ax,hy,aw,hh);
  if(Number.isFinite(readings.course)){
    const px=aw/60;c.strokeStyle=ink;c.beginPath();
    for(let t=Math.ceil((readings.course-31)/5)*5;t<=readings.course+31;t+=5){const x=cx+(t-readings.course)*px;c.moveTo(x,hy);c.lineTo(x,hy+(t%10?3:6));if(t%10===0)flightDeckText(c,String(((t/10)%36+36)%36||36),x,hy+hh*.68,small);}
    c.stroke();
  }
  c.restore();c.fillStyle=green;c.beginPath();c.moveTo(cx,hy+1);c.lineTo(cx-4,hy-5);c.lineTo(cx+4,hy-5);c.fill();
  flightDeckText(c,air.altimeter?air.altimeter.toFixed(2)+' IN':'—',w-6,h-small*.9,small,green,'right');
  if(Number.isFinite(derived.height)){
    const text='HGT '+Math.round(derived.height/10)*10,half=small*.32*text.length+4;
    c.fillStyle='#05080ad0';c.fillRect(cx-half,ay+ah*.9-small*.8,half*2,small*1.6);flightDeckText(c,text,cx,ay+ah*.9,small,green,'center');
  }
  flightDeckText(c,Number.isFinite(vs)?(vs<0?'−':'+')+Math.abs(Math.round(vs/10)*10):'',6,h-small*.9,small,green);
}

// Terrain shading compares surveyed elevation with this aircraft's altitude,
// using the familiar warning-display colors.
function flightDeckTerrainSheet(lon,lat,course,range,altitude){
  const sheet=flightDeckTerrain,size=132;
  const key=[lon.toFixed(3),lat.toFixed(3),Math.round(course/3),range,Math.round(altitude/100)].join('|');
  if(sheet.key===key)return sheet.canvas;
  sheet.key=key;sheet.canvas.width=sheet.canvas.height=size;
  const pen=sheet.canvas.getContext('2d'),image=pen.createImageData(size,size);
  const s=Math.sin(course*radians),k=Math.cos(course*radians),cos=Math.cos(lat*radians);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const right=(x+.5-size/2)/size*2.3*range,ahead=(size*.82-y-.5)/(size*.82)*range*1.12;
    const e=k*right+s*ahead,n=-s*right+k*ahead;
    const metres=landformElevation(lon+e/60/cos,lat+n/60),i=(y*size+x)*4;
    if(metres===null || metres<=1){image.data.set([6,30,52,150],i);continue;}
    const above=metres/.3048-altitude;
    const rgb=above>2000?[176,32,26]:above>-250?[178,138,24]:above>-700?[88,96,28]:above>-1600?[26,82,42]:[14,46,30];
    const grain=(x+y)%2?1:.8;
    image.data.set([rgb[0]*grain,rgb[1]*grain,rgb[2]*grain,255],i);
  }
  pen.putImageData(image,0,0);return sheet.canvas;
}
function paintDeckNavigation(c,w,h,readings,derived,point,camera,regional){
  const {ink,dim,cyan,green,magenta,amber}=flightDeckColors,course=readings.course??camera.course;
  const cx=w/2,cy=h*.84,radius=h*.70,small=Math.max(8,h*.045);
  if(!Number.isFinite(course)){flightDeckText(c,'TRACK NO DATA',cx,h/2,12,amber,'center');return;}
  const altitude=derived.msl??camera.target.alt,range=!readings.airborne?2.5:altitude<3500?6:altitude<9000?12:altitude<20000?25:50;
  const s=Math.sin(course*radians),k=Math.cos(course*radians),cos=Math.cos(camera.target.lat*radians),scale=radius/range;
  const place=(lon,lat)=>{
    const e=flightViewAngleDelta(lon-camera.target.lon)*60*cos,n=(lat-camera.target.lat)*60;
    return [cx+(k*e-s*n)*scale,cy-(s*e+k*n)*scale];
  };
  c.save();c.beginPath();c.rect(0,0,w,h);c.clip();
  if(showTerrain && withinDetailedGeography(camera.target.lon,camera.target.lat)){
    const image=flightDeckTerrainSheet(camera.target.lon,camera.target.lat,course,range,altitude);
    const width=radius*2.3,height=radius*1.12/.82;
    c.save();c.beginPath();c.arc(cx,cy,radius,Math.PI,2*Math.PI);c.lineTo(cx+radius,h);c.lineTo(cx-radius,h);c.closePath();c.clip();
    c.globalAlpha=.8;c.imageSmoothingEnabled=false;c.drawImage(image,cx-width/2,cy-radius*1.12,width,height);c.restore();
  }
  c.strokeStyle='#d7e0e4';c.lineWidth=1.1;c.beginPath();c.arc(cx,cy,radius,Math.PI*1.08,Math.PI*1.92);c.stroke();
  c.setLineDash([4,5]);c.strokeStyle='#d7e0e470';c.beginPath();c.arc(cx,cy,radius/2,Math.PI,2*Math.PI);c.stroke();c.setLineDash([]);
  c.strokeStyle=ink;c.beginPath();
  for(let t=Math.ceil((course-68)/5)*5;t<=course+68;t+=5){
    const a=(t-course)*radians,l=t%10?4:8;c.moveTo(cx+Math.sin(a)*radius,cy-Math.cos(a)*radius);c.lineTo(cx+Math.sin(a)*(radius-l),cy-Math.cos(a)*(radius-l));
    if(t%30===0)flightDeckText(c,String(((t/10)%36+36)%36||36),cx+Math.sin(a)*(radius-17),cy-Math.cos(a)*(radius-17),small*1.1,ink,'center');
  }
  c.stroke();
  for(const field of geo.airports){
    const [x,y]=place(field.lon,field.lat);
    if(Math.hypot(x-cx,y-cy)>radius*.95 || y>h)continue;
    const near=range<=12;
    if(near){c.strokeStyle='#fff';c.lineWidth=2;c.beginPath();for(const [a,b] of field.runways??[]){c.moveTo(...place(...a));c.lineTo(...place(...b));}c.stroke();}
    else{c.strokeStyle=cyan;c.lineWidth=1.2;c.beginPath();c.arc(x,y,3,0,7);c.stroke();}
    flightDeckText(c,field.id,x+7,y+8,small,cyan);
  }
  const line=(samples,color,width)=>{
    if(samples.length<2)return;c.strokeStyle=color;c.lineWidth=width;c.beginPath();
    samples.forEach((p,i)=>i?c.lineTo(...place(p.lon,p.lat)):c.moveTo(...place(p.lon,p.lat)));c.stroke();
  };
  line(flightPathSamples(point,time-240,time,4),'#dfe7ea88',1.3);line(flightPathSamples(point,time,time+600,4),magenta,1.8);
  if(derived.approach){
    const r=derived.approach.runway;c.setLineDash([5,5]);line([flightRunwayPoint(r,-18500,0),r.threshold].map(([lon,lat])=>({lon,lat})),'#fff',1);c.setLineDash([]);
  }
  for(const p of regional.values()){
    if(p.segment.id===point.segment.id || p.segment.kind || !Number.isFinite(p.alt))continue;
    const [x,y]=place(p.lon,p.lat);
    if(Math.hypot(x-cx,y-cy)>radius*.97 || y>h-4)continue;
    const relative=Math.round((p.alt-(readings.altitude??p.alt))/100),near=Math.abs(relative)<12 && Math.hypot(x-cx,y-cy)/scale<6;
    c.beginPath();c.moveTo(x,y-5);c.lineTo(x+4,y);c.lineTo(x,y+5);c.lineTo(x-4,y);c.closePath();
    if(near){c.fillStyle='#fff';c.fill();}c.strokeStyle='#fff';c.lineWidth=1.1;c.stroke();
    flightDeckText(c,(relative<0?'−':'+')+String(Math.abs(relative)).padStart(2,'0'),x,y+(relative<0?12:-12),small,'#fff','center');
  }
  c.strokeStyle=green;c.lineWidth=1;c.beginPath();c.moveTo(cx,cy-9);c.lineTo(cx,cy-radius);c.stroke();
  c.strokeStyle='#fff';c.lineWidth=1.6;c.beginPath();c.moveTo(cx,cy-9);c.lineTo(cx+7,cy+8);c.lineTo(cx-7,cy+8);c.closePath();c.stroke();
  c.restore();
  flightDeckText(c,'TRK '+String(Math.round(course+360)%360).padStart(3,'0')+'° T',cx,small*1.1,small*1.15,green,'center');
  flightDeckText(c,range+' NM',w-7,small*1.1,small,dim,'right');
  flightDeckText(c,'GS '+(Number.isFinite(readings.speed)?Math.round(readings.speed):'—'),7,small*1.1,small,ink);
}
// Side view along the flown track, with the ground that lay beneath it.
function paintDeckVertical(c,w,h,point,camera,readings,derived){
  const {ink,dim,green,magenta,amber,cyan}=flightDeckColors,small=Math.max(8,h*.045);
  const left=w*.15,right=w-9,top=h*.13,bottom=h*.88;
  flightDeckText(c,'VERTICAL PROFILE',7,small*1.1,small,ink);
  const samples=flightPathSamples(point,time,time+180,3);
  if(!readings.airborne || samples.length<3){flightDeckText(c,readings.airborne?'NO RECORDED PATH AHEAD':'ON GROUND',w/2,h/2,Math.max(10,h*.05),amber,'center');return;}
  let distance=0;const cos=Math.cos(camera.target.lat*radians);
  const profile=samples.map((p,i)=>{
    if(i)distance+=Math.hypot(flightViewAngleDelta(p.lon-samples[i-1].lon)*cos,p.lat-samples[i-1].lat)*60;
    return {d:distance,alt:p.alt,ground:Math.max(0,showTerrain?(landformElevation(p.lon,p.lat)??0)/.3048:0)};
  });
  const reach=Math.max(1,distance),raw=Math.max(...profile.map(p=>Math.max(p.alt,p.ground)))*1.2,step=[200,500,1000,2000,5000,10000].find(s=>raw/s<=6)??10000,max=Math.max(step*2,Math.ceil(raw/step)*step);
  const x=d=>left+d/reach*(right-left),y=a=>bottom-a/max*(bottom-top);
  c.strokeStyle='#ffffff1c';c.lineWidth=1;c.beginPath();
  for(let a=0;a<=max;a+=step){c.moveTo(left,y(a));c.lineTo(right,y(a));flightDeckText(c,a>=10000?a/1000+'k':String(a),left-5,y(a),small,dim,'right');}
  c.stroke();
  c.beginPath();c.moveTo(left,bottom);for(const p of profile)c.lineTo(x(p.d),y(p.ground));c.lineTo(right,bottom);c.closePath();
  c.fillStyle='#3a4a2c';c.fill();c.strokeStyle='#8fae62';c.lineWidth=1.3;c.stroke();
  const a=derived.approach;
  if(a){
    const zero=a.before/1852;c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
    c.setLineDash([5,4]);c.strokeStyle='#fff';c.beginPath();c.moveTo(x(0),y(a.elevation+50+a.before*Math.tan(3*radians)/.3048));c.lineTo(x(zero),y(a.elevation+50));c.stroke();c.setLineDash([]);
    c.strokeStyle='#fff';c.lineWidth=3;c.beginPath();c.moveTo(x(zero),y(a.elevation));c.lineTo(x(zero+a.runway.length/1852),y(a.elevation));c.stroke();c.restore();
  }
  c.strokeStyle=magenta;c.lineWidth=2;c.beginPath();profile.forEach((p,i)=>i?c.lineTo(x(p.d),y(p.alt)):c.moveTo(x(0),y(p.alt)));c.stroke();
  const py=y(profile[0].alt);c.fillStyle='#fff';c.beginPath();c.moveTo(left+9,py);c.lineTo(left-3,py-5);c.lineTo(left-3,py+5);c.fill();
  flightDeckText(c,a?a.runway.field.id+' '+a.runway.label+'  '+a.glide.toFixed(1)+'°':'FT MSL',w-7,small*1.1,small,a?green:dim,'right');
  flightDeckText(c,reach.toFixed(1)+' NM · 3 MIN AHEAD',(left+right)/2,h-small*.95,small,dim,'center');
}

function paintFlightDeck(c,W,H,readings,derived,air,point,camera,regional){
  const height=flightDeckHeight(H),top=H-height,brow=height*.13;
  c.save();
  // Glareshield, then the instrument panel below its shadow.
  const shield=new Path2D();shield.moveTo(0,top+brow*1.2);shield.bezierCurveTo(W*.22,top-brow*.35,W*.78,top-brow*.35,W,top+brow*1.2);shield.lineTo(W,H);shield.lineTo(0,H);shield.closePath();
  const panel=c.createLinearGradient(0,top,0,H);panel.addColorStop(0,'#1a1d20');panel.addColorStop(.16,'#0a0c0e');panel.addColorStop(.24,'#23282c');panel.addColorStop(1,'#15191c');
  c.fillStyle=panel;c.fill(shield);
  c.strokeStyle='#6f7b8070';c.lineWidth=1.4;c.beginPath();c.moveTo(0,top+brow*1.2);c.bezierCurveTo(W*.22,top-brow*.35,W*.78,top-brow*.35,W,top+brow*1.2);c.stroke();
  const compact=W<680,count=compact?2:3,gap=compact?8:Math.min(20,W*.014),side=Math.min(height-brow*1.5-14,(W-gap*(count+1))/count);
  const width=compact?side:Math.min(side*1.5,(W-gap*(count+1))/count),y=H-side-9;
  let x=(W-count*width-(count-1)*gap)/2;
  for(let i=0;i<count;i++,x+=width+gap){
    c.fillStyle='#070a0c';c.strokeStyle='#4b555b';c.lineWidth=1;c.beginPath();c.roundRect(x-5,y-5,width+10,side+10,8);c.fill();c.stroke();
    c.save();c.beginPath();c.roundRect(x,y,width,side,4);c.clip();c.fillStyle=flightDeckColors.screen;c.fillRect(x,y,width,side);c.translate(x,y);
    if(i===0)paintDeckPrimary(c,width,side,readings,derived,air);
    if(i===1)paintDeckNavigation(c,width,side,readings,derived,point,camera,regional);
    if(i===2)paintDeckVertical(c,width,side,point,camera,readings,derived);
    const glass=c.createLinearGradient(0,0,width,side);glass.addColorStop(0,'#ffffff10');glass.addColorStop(.35,'#ffffff03');glass.addColorStop(1,'#ffffff00');
    c.fillStyle=glass;c.fillRect(0,0,width,side);c.restore();
  }
  c.restore();
}
