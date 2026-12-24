// Conformal symbology. The horizon, pitch ladder, flight-path marker and
// runway outline all project through the scenery camera, so they stay on the
// world while the aircraft banks or the pilot looks away.
const flightHudInk='#86ffb9';
let flightInstrumentStyle=query.get('panel')==='deck'?'deck':'hud';
function flightHudStroke(c,width=1.5){
  c.strokeStyle='#01120a8c';c.lineWidth=width+2.4;c.stroke();
  c.strokeStyle=flightHudInk;c.lineWidth=width;c.stroke();
}
function flightHudText(c,text,x,y,align='left',size=12,color=flightHudInk){
  c.font='600 '+size+'px ui-monospace,SFMono-Regular,Menlo,monospace';c.textAlign=align;c.textBaseline='middle';
  c.strokeStyle='#01120ab0';c.lineWidth=3.4;c.lineJoin='round';c.strokeText(text,x,y);c.fillStyle=color;c.fillText(text,x,y);
}
// Load factor and turn rate follow from the same coordinated-turn estimate as bank.
function flightHudDerived(camera,readings,approach){
  const bank=readings.bank,metresPerSecond=(readings.speed??0)*.514444;
  const terrain=showTerrain?landformElevation(camera.target.lon,camera.target.lat):null;
  return {
    load:Number.isFinite(bank)?1/Math.cos(bank*radians):null,
    turn:Number.isFinite(bank) && metresPerSecond>10?9.80665*Math.tan(bank*radians)/metresPerSecond/radians:null,
    msl:readings.airborne && !readings.gap?camera.target.alt:null,
    height:readings.airborne && !readings.gap && terrain!==null?Math.max(0,camera.target.alt-terrain/flightViewFeetToMetres):null,
    approach,
  };
}
function paintFlightSymbology(c,W,H,camera,readings,derived,air,deck){
  const compact=W<700,project=(h,e)=>{const v=camera.direction(h,e);return v.z>.08?camera.toScreen(v):null;};
  const course=camera.course,known=Number.isFinite(course),center=known?project(course,camera.pathAngle):null;
  const arc=compact?Math.min(H*.33,118):Math.min(H*(H<650?.325:.36),270),reach=compact?W*.26:Math.min(W*.19,230);
  c.save();c.lineCap='round';
  // World horizon, broken around the aircraft symbol.
  const horizon=[];
  for(let a=-60;a<=60;a+=4)horizon.push(project(camera.heading+a,0));
  c.save();c.globalAlpha=deck?.38:.85;c.beginPath();
  for(let i=1;i<horizon.length;i++){
    const p=horizon[i-1],q=horizon[i];
    if(!p || !q)continue;
    c.moveTo(p.x,p.y);c.lineTo(q.x,q.y);
  }
  if(!compact && !deck){
    // Heading ticks on the real horizon.
    for(let h=Math.ceil((camera.heading-45)/10)*10;h<=camera.heading+45;h+=10){
      const p=project(h,0),q=project(h,.55);if(p && q){c.moveTo(p.x,p.y);c.lineTo(q.x,q.y);}
    }
  }
  flightHudStroke(c,1);c.restore();
  const {approach}=derived;
  if(approach && readings.airborne && !readings.gap){
    const {runway,elevation}=approach,half=runway.width/2,feet=Math.max(0,showTerrain?elevation:0);
    const corners=[[0,-half],[runway.length,-half],[runway.length,half],[0,half]].map(([s,t])=>{
      const [lon,lat]=flightRunwayPoint(runway,s,t);return camera.project(lon,lat,feet);
    });
    if(corners.every(Boolean)){
      c.beginPath();corners.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));c.closePath();flightHudStroke(c,1.3);
    }
  }
  if(!deck && center && readings.airborne){
    if(readings.attitudeValid){
      c.save();c.beginPath();c.ellipse(W/2,H/2,reach,arc*.86,0,0,2*Math.PI);c.clip();
      const wing=compact?32:52,gap=compact?20:34;
      for(let e=-30;e<=30;e+=5){
        if(!e)continue;
        const p=project(course,e),q=project(course+1,e);
        if(!p || !q)continue;
        const l=Math.hypot(q.x-p.x,q.y-p.y)||1,ux=(q.x-p.x)/l,uy=(q.y-p.y)/l,nx=-uy,ny=ux,tick=(e>0?1:-1)*7;
        if(Math.hypot(p.x-center.x,p.y-center.y)<26)continue;
        c.beginPath();c.setLineDash(e<0?[8,6]:[]);
        for(const s of [-1,1]){c.moveTo(p.x+s*ux*gap,p.y+s*uy*gap);c.lineTo(p.x+s*ux*(gap+wing),p.y+s*uy*(gap+wing));}
        flightHudStroke(c,1.35);c.setLineDash([]);c.beginPath();
        for(const s of [-1,1]){
          const x=p.x+s*ux*(gap+wing),y=p.y+s*uy*(gap+wing);c.moveTo(x,y);c.lineTo(x+nx*tick,y+ny*tick);
          c.save();c.translate(p.x+s*ux*(gap+wing+15),p.y+s*uy*(gap+wing+15));c.rotate(Math.atan2(uy,ux));
          flightHudText(c,String(Math.abs(e)),0,0,'center',11);c.restore();
        }
        flightHudStroke(c,1.35);
      }
      c.restore();
      // Bank scale: fixed marks with a sky pointer.
      const r=arc,cx=W/2,cy=H/2;
      c.beginPath();
      for(const d of [-45,-30,-20,-10,0,10,20,30,45]){
        const a=d*radians,o=r+(d%30===0?10:6);
        c.moveTo(cx+Math.sin(a)*r,cy-Math.cos(a)*r);c.lineTo(cx+Math.sin(a)*o,cy-Math.cos(a)*o);
      }
      flightHudStroke(c,1.3);
      const a=clamp(readings.bank,-55,55)*radians;
      c.save();c.translate(cx,cy);c.rotate(-a);c.beginPath();c.moveTo(0,-r+2);c.lineTo(6,-r+12);c.lineTo(-6,-r+12);c.closePath();flightHudStroke(c,1.4);c.restore();
    }else flightHudText(c,'ATT · NO DATA',W/2,H*.5+54,'center',12,'#ffd796');
  }
  // Flight-path marker: where the aircraft is going, not where it points.
  if(center){
    c.beginPath();c.arc(center.x,center.y,7,0,2*Math.PI);
    c.moveTo(center.x-7,center.y);c.lineTo(center.x-20,center.y);c.moveTo(center.x+7,center.y);c.lineTo(center.x+20,center.y);
    c.moveTo(center.x,center.y-7);c.lineTo(center.x,center.y-14);flightHudStroke(c,1.8);
  }
  if(approach && known && readings.airborne && !readings.gap){
    // Dashed three-degree reference: put the marker and threshold on it together.
    const p=project(approach.runway.course,-3);
    if(p && !deck){
      const s=Math.sin(camera.roll*radians),k=Math.cos(camera.roll*radians);
      c.beginPath();c.setLineDash([9,7]);
      for(const side of [-1,1]){c.moveTo(p.x+side*30*k,p.y-side*30*s);c.lineTo(p.x+side*104*k,p.y-side*104*s);}
      flightHudStroke(c,1.3);c.setLineDash([]);
      if(!compact)flightHudText(c,'−3.0°',p.x+112*k,p.y-112*s,'left',11);
    }
    if(!compact && !deck){
      const x=W/2+Math.min(W*.19,206)-12,y=H*.49,dot=26;
      c.beginPath();for(const i of [-2,-1,1,2]){c.moveTo(x+3,y+i*dot);c.arc(x,y+i*dot,3,0,2*Math.PI);}
      c.moveTo(x-8,y);c.lineTo(x+8,y);flightHudStroke(c,1.2);
      // One dot is 0.35°, the usual angular glideslope sensitivity.
      const off=clamp((approach.glide-3)/.35,-2.4,2.4)*dot;
      c.beginPath();c.moveTo(x,y+off-7);c.lineTo(x+6,y+off);c.lineTo(x,y+off+7);c.lineTo(x-6,y+off);c.closePath();
      c.fillStyle='#ff8ce6';c.fill();c.strokeStyle='#30122a';c.lineWidth=1;c.stroke();
    }
  }
  c.restore();
}
// Text blocks sit under the tapes and stay level with the glass.
function paintFlightHudData(c,W,H,readings,derived,air){
  if(W<820 || H<430)return;
  const left=W/2-Math.min(W*.29,310),right=W/2+Math.min(W*.29,310),y=H*.49+98,line=17;
  const number=(v,d=0)=>Number.isFinite(v)?detailNumber.format(Number(v.toFixed(d))):'—';
  const rows=[['G EST',Number.isFinite(derived.load)?derived.load.toFixed(2):'—'],
    ['TURN',Number.isFinite(derived.turn)?Math.abs(derived.turn).toFixed(1)+'°/s'+(Math.abs(derived.turn)<.05?'':derived.turn<0?' L':' R'):'—']];
  rows.forEach(([k,v],i)=>{flightHudText(c,k,left-4,y+i*line,'left',10);flightHudText(c,v,left+48,y+i*line,'left',12);});
  const side=[['MSL',Number.isFinite(derived.msl)?number(Math.round(derived.msl/10)*10):'—'],
    ['HGT',Number.isFinite(derived.height)?number(Math.round(derived.height/10)*10):'—'],
    ['ALTM',air.altimeter?air.altimeter.toFixed(2)+' '+air.station:'—']];
  side.forEach(([k,v],i)=>{flightHudText(c,k,right-94,y+i*line,'left',10);flightHudText(c,v,right-54,y+i*line,'left',12);});
  const a=derived.approach;
  if(a && readings.airborne && !readings.gap){
    const text=a.runway.field.id+(a.runway.label?' RWY '+a.runway.label:'')+'   '+(a.before/1852).toFixed(1)+' NM   '+a.glide.toFixed(1)+'° TO TDZ';
    flightHudText(c,text,W/2,H-76,'center',12);
  }
}
