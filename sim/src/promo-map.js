// A steady north-up tracking camera can slide cached geography underneath the
// subject. Rasterize the padded map again only at the next grid cell or zoom.
let promoGroundKey='';
let promoMapMode='follow';
function framePromoApproach(){
  if(promoMapMode==='surface'){
    const [west,south,east,north]=layouts.airports[airport.id].bbox;
    centerX=(west+east)/2;centerY=(merc(north)+merc(south))/2;
    k=Math.min(W/((east-west)*1.15),H/((merc(north)-merc(south))*1.18));
    return;
  }
  // Lead the tracking shot toward the runway while leaving room behind
  // UAL916 for the recorded trail. Scale is stable throughout the approach.
  centerX+=(airport.lon-centerX)*.35;
  centerY+=(merc(airport.lat)-centerY)*.35;
}
function promoTrafficColor(p){
  if(p.segment.id===selected)return palette.selected;
  return {vehicle:'#beb4ff',aircraft:'#dfb878',unknown:'#b7c1c4'}[p.segment.kind] || '#9acdeb';
}

function paintPromoContextTrail(p){
  // One path per real leg. Tiny subpixel displacements accumulate before we
  // place a vertex, so a moving vehicle keeps its trail at the airport scale.
  const stop=time-(p.segment.kind?105:180),points=p.segment.points;
  let x=p.x,y=p.y,lastTime=time,moved=false;
  ctx.beginPath();ctx.moveTo(x,y);
  for(let i=p.i;i>=0 && lastTime>stop;i--){
    const obs=points[i],to=flatXY(obs[2]/10000,obs[1]/10000);
    const f=obs[0]<stop?(lastTime-stop)/(lastTime-obs[0]):1;
    const px=x+(to[0]-x)*f,py=y+(to[1]-y)*f;
    if(Math.hypot(px-x,py-y)>.1){
      ctx.lineTo(px,py);x=px;y=py;moved=true;
    }
    lastTime=obs[0];
  }
  if(moved){
    ctx.strokeStyle=promoTrafficColor(p);
    ctx.globalAlpha=p.alpha*(p.segment.kind==='vehicle'?.8:p.segment.kind?.60:.74);
    ctx.lineWidth=p.segment.kind==='vehicle'?1.5:p.segment.kind?1:1.4;
    ctx.stroke();ctx.globalAlpha=1;
  }
  return moved;
}

function paintPromoDestination(){
  const [x,y]=flatXY(airport.lon,airport.lat);
  if(!inView(x,y))return;
  ctx.save();ctx.lineWidth=1;ctx.strokeStyle='#abcebf';ctx.fillStyle='#152623';
  ctx.beginPath();ctx.arc(x,y,3.5,0,2*Math.PI);ctx.fill();ctx.stroke();
  ctx.font='600 11px ui-monospace,monospace';ctx.textAlign='right';ctx.textBaseline='middle';
  ctx.strokeStyle='#152623';ctx.lineWidth=3;ctx.lineJoin='round';
  ctx.strokeText(airport.id,x-7,y-4);ctx.fillStyle='#c2e4d5';ctx.fillText(airport.id,x-7,y-4);
  ctx.restore();
}
function paintPromoContextLabels(points){
  const surface=promoMapMode==='surface',fix=aircraftFollow?.fix;
  if(!fix)return;
  const [targetX,targetY]=flatXY(fix.lon,fix.lat);
  const distance=p=>Math.hypot(p.x-targetX,p.y-targetY);
  const context=points.filter(p=>p.status!=='lastSeen' &&
    (surface?(p.segment.kind==='vehicle' && isMoving(p)):!p.segment.kind));
  context.sort((a,b)=>surface?(b.speed??0)-(a.speed??0):distance(a)-distance(b));
  ctx.save();ctx.font='550 10px ui-monospace,monospace';ctx.textBaseline='middle';ctx.textAlign='left';
  let labels=0;
  for(const p of context){
    if(paintTrafficTag(p,trafficLabel(p.segment)))labels++;
    if(labels>=(surface?5:W<500?2:3))break;
  }
  ctx.restore();
}
function paintPromoMapBackground(){
  const pad=96,worldStep=pad/k;
  const tileX=Math.round(centerX/worldStep)*worldStep,tileY=Math.round(centerY/worldStep)*worldStep;
  const width=W+2*pad,height=H+2*pad;
  const minute=Math.floor(time/60),ratio=sceneryRatio;
  const key=[tileX,tileY,k,W,H,ratio,minute,cityStructures.version].join('|');
  if(key!==promoGroundKey){
    const cameraX=centerX,cameraY=centerY;
    try{
      // The shared road and building renderers use the current Mercator center.
      centerX=tileX;centerY=tileY;
      resetOrbitPicks();
      sceneLight=cityLight(minute*60,tileX,Math.atan(Math.sinh(tileY*radians))/radians);
      const pixelWidth=Math.round(width*ratio),pixelHeight=Math.round(height*ratio);
      if(base.width!==pixelWidth)base.width=pixelWidth;
      if(base.height!==pixelHeight)base.height=pixelHeight;
      base.style.width=width+'px';base.style.height=height+'px';
      back.setTransform(ratio,0,0,ratio,0,0);
      const project=(lon,lat)=>[width/2+(lon-tileX)*k,height/2-(merc(lat)-tileY)*k];
      paintBase(back,width,height,project,k,airport,null,'airport',palette,{hud:false,selectedMarker:false});
      const streetNames=paintCityRoads(back,null,width,height,k,false);
      paintCityBuildings(back,null,width,height,k);
      paintBridges(back,null,width,height,k);
      streetNames?.();
      const fields=geo.airports.filter(field=>{
        const [x,y]=project(field.lon,field.lat);
        return x>-60 && x<width+60 && y>-60 && y<height+60;
      });
      paintDetail(back,fields,k>=6000,{width,height,xy:project});
      paintWaterLabels(back,null,width,height,k,project);
      promoGroundKey=key;
    }finally{centerX=cameraX;centerY=cameraY;}
  }
  const dx=(tileX-centerX)*k-pad,dy=(centerY-tileY)*k-pad;
  base.style.transform='translate('+dx+'px,'+dy+'px)';
}
