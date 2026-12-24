function drawFlightViewModel(ctx,camera,contact,fog,opacity){
  const {frame,lon,lat,alt,view,heading,pitch,bank}=contact;
  const model=aircraftMesh(frame,(promoMap || simMode) && contact.subject?'exterior':'traffic',contact.ground);
  const angle=heading*radians, climb=pitch*radians;
  const eastPerM=1/(111319.49*Math.max(.01,Math.cos(lat*radians))), northPerM=1/111319.49;
  const east=camera.toView(lon+eastPerM,lat,alt),north=camera.toView(lon,lat+northPerM,alt),up=camera.toView(lon,lat,alt+1/.3048);
  const c=Math.cos(angle),s=Math.sin(angle),cp=Math.cos(climb),sp=Math.sin(climb);
  const cb=Math.cos(bank*radians),sb=Math.sin(bank*radians);
  const basis={};
  for(const key of ['x','y','z']){
    const e=east[key]-view[key],n=north[key]-view[key],u=up[key]-view[key],f=s*e+c*n;
    const right=c*e-s*n,bodyUp=cp*u-sp*f;
    basis[key]=[cb*right-sb*bodyUp,sb*right+cb*bodyUp,sp*u+cp*f];
  }
  const projected=posedRotorVertices(model,rotorPhaseAt(contact.point,frame,time)).map(([x,y,z])=>{
    const transform=axis=>view[axis]+x*basis[axis][0]+y*basis[axis][1]+z*basis[axis][2];
    const p={x:transform('x'),y:transform('y'),z:transform('z')};
    if(p.z<camera.near)return null;
    const screen=camera.toScreen(p);
    return {x:screen.x,y:screen.y,z:p.z};
  });
  paintAircraftMesh(ctx,model,projected,.42,fog?color=>flightFogColor(color,fog,opacity):null);
}

function drawFlightSurfaceVehicle(c,camera,contact,fog,opacity){
  const {point,x,y,alt,lon,lat}=contact;
  if(contact.size<6 || !Number.isFinite(point.bearing)){
    // The source identifies a surface vehicle, but has no make or dimensions.
    // Keep a small rectangular contact at distances below model resolution.
    c.globalAlpha*=1-opacity;
    c.fillStyle='#c0b5ff';c.strokeStyle='#343448';c.lineWidth=1;
    c.fillRect(x-2.4,y-1.7,4.8,3.4);c.strokeRect(x-2.4,y-1.7,4.8,3.4);
    return;
  }
  const h=point.bearing*radians,s=Math.sin(h),co=Math.cos(h);
  const lonPerM=1/(111319.49*Math.cos(lat*radians)),latPerM=1/111319.49;
  const corner=(right,forward,up)=>camera.project(lon+(co*right+s*forward)*lonPerM,
    lat+(-s*right+co*forward)*latPerM,alt+up/.3048);
  const ring=(z,front,rear,half)=>[corner(-half,front,z),corner(half,front,z),
    corner(half,rear,z),corner(-half,rear,z)];
  const lower=ring(-.8,2.55,-2.55,1.05),belt=ring(.15,2.55,-2.55,1.05);
  const roof=ring(.95,1.25,-1.6,.86);
  if([...lower,...belt,...roof].some(p=>!p))return;
  const faces=[];
  function face(vertices,color){
    faces.push({vertices,color,depth:vertices.reduce((sum,p)=>sum+p.z,0)/vertices.length});
  }
  for(let i=0;i<4;i++){
    const j=(i+1)%4;
    face([lower[i],lower[j],belt[j],belt[i]],i===1?'#86809f':'#aba5be');
    face([belt[i],belt[j],roof[j],roof[i]],i===0?'#465968':'#797791');
  }
  face(roof,'#c6bfe2');
  for(const f of faces.sort((a,b)=>b.depth-a.depth)){
    c.fillStyle=fog?flightFogColor(f.color,fog,opacity):f.color;
    c.beginPath();f.vertices.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));c.closePath();c.fill();
  }
}

function paintFlightViewTraffic(ctx,camera,width,height,point,regionalPositions,mode,reserved=[],fog=null){
  const contacts=[];
  const lens=camera.focal;
  function add(p,subject){
    const groundVehicle=p.segment.kind==='vehicle',ground=groundVehicle || p.segment.kind==='aircraft';
    const frame=groundVehicle?null:getAircraftProfile(p.segment,time);
    const lon=subject?camera.target.lon:p.lon,lat=subject?camera.target.lat:p.lat;
    const reported=flightSceneAltitude(p,time);
    if(!subject && !Number.isFinite(p.displayAlt??p.alt))return;
    const alt=subject?camera.target.alt:reported+(ground?(groundVehicle?1:frame.groundHeight)/.3048:0);
    const view=camera.toView(lon,lat,alt);
    if(view.z<camera.near)return;
    const metres=Math.hypot(view.x,view.y,view.z);
    if(!subject && metres>(ground?7:35)*1852)return;
    const screen=camera.toScreen(view),size=(groundVehicle?5.1:frame.span)*lens/view.z;
    if(screen.x<0 || screen.x>width || screen.y<0 || screen.y>height)return;
    const scene=camera.scenePoint?.(screen.x,screen.y)??screen;
    if(!subject && (flightViewTerrainOccluded(scene.x,scene.y,view.z) ||
        flightStructureScene?.occluded(scene.x,scene.y,view.z)))return;
    contacts.push({point:p,subject,ground,groundVehicle,frame,view,lon,lat,alt,size,x:screen.x,y:screen.y,
      radius:clamp(size*.5+2,7,subject?110:26),distanceNm:metres/1852,
      heading:subject?(camera.course??camera.heading):(p.bearing ?? 0),pitch:subject?camera.pathAngle:0,
      bank:subject?(camera.bank??0):0});
  }
  for(const p of regionalPositions.values()){
    if(p.segment.id===point.segment.id)continue;
    if(p.segment.kind && p.segment.kind!=='aircraft' && !(promoMap && p.segment.kind==='vehicle'))continue;
    add(p,false);
  }
  if(mode==='chase')add(point,true);
  const scenery=iadActive && iadLoungesOn?visibleFlightLounges(camera,width,height):[];
  const drawables=scenery.length?[...contacts,...scenery]:contacts;
  drawables.sort((a,b)=>b.view.z-a.view.z);
  ctx.save();
  for(const contact of drawables){
    if(contact.vehicle){drawFlightLounge(ctx,camera,contact,fog);continue;}
    const opacity=fog?flightFogOpacity(fog,contact.distanceNm*1852):0;
    if(opacity>.985)continue;
    ctx.globalAlpha=contact.subject?1:clamp(contact.point.alpha??1,0,1);
    contact.painted=true;
    if(contact.groundVehicle){
      drawFlightSurfaceVehicle(ctx,camera,contact,fog,opacity);
    }else if(contact.subject || (contact.size>=10 && Number.isFinite(contact.point.bearing))){
      drawFlightViewModel(ctx,camera,contact,fog,opacity);
    }else{
      // At a distance the aircraft can be smaller than one physical pixel.
      // A small diamond marks its replay position at a consistent pick size.
      const {x,y}=contact,r=clamp(contact.size/2,2.1,4.5);
      ctx.globalAlpha*=1-opacity;
      ctx.fillStyle=contact.ground?'#d2b08b':'#d2e5e8';ctx.strokeStyle='#1c2b34';ctx.lineWidth=1.2;
      if(contact.frame.family==='rotor'){
        ctx.save();ctx.translate(x,y);ctx.scale(.72,.72);
        drawProfileSymbol(ctx,'aircraft',contact.point.bearing,camera.heading,'rotor');
        ctx.restore();
      }else{
        ctx.beginPath();ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();ctx.stroke();ctx.fill();
      }
    }
  }
  if(scenery.length)contacts.sort((a,b)=>a.view.z-b.view.z);else contacts.reverse();
  if(showLabels && !promoMap){
    const labels=[];
    ctx.font='500 10px ui-monospace, monospace';ctx.textBaseline='middle';ctx.textAlign='left';
    for(const c of contacts){
      // A parked airport full of callsigns would cover the runway on final.
      if(c.ground && !camera.groundLabels && c.distanceNm>1)continue;
      if(c.subject || c.point.alpha<.25 || c.y<24 || c.y>height-28)continue;
      if(labels.length>=(width<520?3:6))break;
      const name=trafficLabel(c.point.segment);
      const distance=c.distanceNm<1?c.distanceNm.toFixed(1):Math.round(c.distanceNm);
      const label=name+'  '+distance+' NM',w=Math.ceil(ctx.measureText(label).width)+10,h=17;
      const candidates=[[c.x+9,c.y-21],[c.x-w-9,c.y-21],[c.x+9,c.y+6],[c.x-w-9,c.y+6]];
      let box=null;
      for(const [left,top] of candidates){
        const x=clamp(left,2,width-w-2),y=clamp(top,2,height-h-2);
        const overlaps=b=>x<b[2]+3 && x+w>b[0]-3 && y<b[3]+2 && y+h>b[1]-2;
        if(!reserved.some(overlaps) && !labels.some(overlaps)){box=[x,y,x+w,y+h];break;}
      }
      if(!box)continue;
      const [x,y]=box;
      labels.push(box);c.labelBounds=box;
      ctx.globalAlpha=c.point.alpha??1;ctx.fillStyle='#07141ac0';
      ctx.beginPath();ctx.roundRect(x,y,w,h,3);ctx.fill();
      ctx.fillStyle=c.ground?'#dfc4a7':'#cbe0e4';ctx.fillText(label,x+5,y+h/2);
    }
  }
  ctx.restore();
  return contacts;
}
