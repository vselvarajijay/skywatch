// Keep the batches already sorted and culled by the basemap painter. Only a
// gesture start asks for a surface intersection. Playback frames reuse them.
let orbitCityBatch=[], orbitBridgeBatch=[], orbitAirportBatch=[], orbitTowerFaces=[];
const orbitLabels=[], orbitAirfields=[], orbitBaseMarks=[];
const orbitPathContext=document.createElement('canvas').getContext('2d');
function registerOrbitFieldMark(field,rect,x,y){
  const offsets=rect.map((v,i)=>v-(i%2?y:x));
  orbitBaseMarks.push({field,offsets});
}
function resetOrbitPicks(){
  orbitCityBatch=[];orbitBridgeBatch=[];orbitAirportBatch=[];orbitTowerFaces=[];
  orbitLabels.length=0;orbitAirfields.length=0;orbitBaseMarks.length=0;
}
function registerOrbitLabel(bounds,lon,lat,alt,kind,id){
  orbitLabels.push({bounds,anchor:{lon,lat,alt,kind,id}});
}
function resolveOrbitHit(x,y){
  if(x<0 || x>W || y<0 || y>H)return null;
  const inside=([l,t,r,b])=>x>=l && x<=r && y>=t && y<=b;
  const trafficAnchor=p=>({lon:p.lon,lat:p.lat,alt:p.displayAlt??0,
    kind:!p.segment.kind || p.segment.kind==='aircraft'?'aircraft':'vehicle',id:p.segment.id});
  for(let i=trafficPickBoxes.length-1;i>=0;i--){
    const tag=trafficPickBoxes[i];
    if(!inside(tag.bounds))continue;
    if(tag.point)return trafficAnchor(tag.point);
    const field=airports.get(tag.field);
    if(field)return {lon:field.lon,lat:field.lat,alt:airfieldElevation(field.id),kind:'airport',id:field.id};
  }
  if(iadActive){
    const picked=iadLoungeHitAt(x,y);
    if(picked){
      const v=picked.vehicle;
      return {lon:v.lon,lat:v.lat,alt:airfieldElevation('IAD')+3/.3048,kind:'mobile-lounge',id:v.id};
    }
  }
  let closest=null,nearest=Infinity;
  for(let i=hit.length-1;i>=0;i--){
    const p=hit[i],distance=Math.hypot(x-p.x,y-p.y);
    if(distance<nearest && (distance<=12 || mapAirframeContains(p,x,y))){closest=p;nearest=distance;}
  }
  if(closest)return trafficAnchor(closest);
  for(let i=orbitLabels.length-1;i>=0;i--)if(inside(orbitLabels[i].bounds))return orbitLabels[i].anchor;

  const angle=(cam?.yaw??0)*radians,pitch=(cam?.pitch??0)*radians;
  const sy=Math.sin(angle),cy=Math.cos(angle),sp=Math.sin(pitch);
  const cp=cam?.pitch===90?0:Math.cos(pitch),midY=cam?.groundCenterY??H/2;
  const unmerc=n=>Math.atan(Math.sinh(n*radians))/radians;
  function vertex(lon,lat,alt){
    const [sx,syScreen]=projectTrack(lon,lat,alt);
    return {x:sx,y:syScreen,f:k*(sy*(lon-centerX)+cy*(merc(lat)-centerY)),alt};
  }
  // The same screen pixel can represent many heights, particularly at 90°.
  // Its forward distance on a rendered surface disambiguates longitude,
  // latitude and elevation even when a ground-plane inverse is singular.
  function world(sx,screenY,f,alt,kind,id){
    const across=sx-W/2;
    const lon=centerX+(cy*across+sy*f)/k, lat=unmerc(centerY+(-sy*across+cy*f)/k);
    if(sp>1e-7)alt=(midY-cp*f-screenY)*111319.49079327358*Math.cos(lat*radians)/(sp*.3048*k);
    return {lon,lat,alt,kind,id};
  }
  function contains(points){
    let inside=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const a=points[i],b=points[j];
      if((a.y>y)!==(b.y>y) && x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }
    return inside;
  }
  // f is affine across a planar projected face, including concave roof rings.
  function faceDepth(p){
    const a=p[0];
    for(let i=2;i<p.length;i++){
      const b=p[i-1],c=p[i],bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y;
      const determinant=bx*cy-by*cx;
      if(Math.abs(determinant)<1e-7)continue;
      const u=((x-a.x)*cy-(y-a.y)*cx)/determinant,v=(bx*(y-a.y)-by*(x-a.x))/determinant;
      return a.f+(b.f-a.f)*u+(c.f-a.f)*v;
    }
    return a.f;
  }
  function pickVolume(bottom,top,alt,facing){
    const roofs=top.filter(contains);
    if(roofs.length%2)return world(x,y,faceDepth(roofs[0]),alt,'building');
    let nearest=Infinity;
    for(let n=0;n<top.length;n++){
      const ring=top[n],foot=bottom[n];
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        if((ring[i].x-ring[j].x)*facing<=.04)continue;
        const quad=[foot[j],foot[i],ring[i],ring[j]];
        if(contains(quad))nearest=Math.min(nearest,faceDepth(quad));
      }
    }
    return Number.isFinite(nearest)?world(x,y,nearest,alt,'building'):null;
  }
  for(let i=orbitAirportBatch.length-1;i>=0;i--){
    const {type,building,lower,upper,feature}=orbitAirportBatch[i];
    if(type){
      const field=airfieldElevation('SFO');
      const rise=type==='tower'?feature.heightFt:(feature.heightM??data.sfoMasts.schematicHeightM)/.3048;
      const foot=vertex(feature.lon,feature.lat,field),top=vertex(feature.lon,feature.lat,field+rise);
      const extent=type==='tower'?18*k/sfoMetresPerDegree+4:2.8;
      if(Math.abs(foot.x-x)>extent || y<top.y-extent || y>foot.y+extent)continue;
      if(type==='mast'){
        if(cam.pitch>=7 && foot.y-top.y>=1 && y>=top.y-1 && y<=foot.y+1)
          return world(foot.x,clamp(y,top.y,foot.y),foot.f,field,'landmark','mast');
      }else{
        for(let n=orbitTowerFaces.length-1;n>=0;n--){
          const points=orbitTowerFaces[n].face.vertices.map(([lon,lat,h])=>vertex(lon,lat,field+h));
          const [a,b,c]=points;
          if((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)>1e-6 || !contains(points))continue;
          return world(x,y,faceDepth(points),field,'landmark','tower');
        }
      }
      continue;
    }
    const [sx,baseY]=projectTrack(building.cx,building.cy,lower);
    const reach=building.radius*k+2;
    if(Math.abs(sx-x)>reach || y>baseY+reach || y<projectTrack(building.cx,building.cy,upper)[1]-reach)continue;
    const project=height=>building.rings.map(r=>r.map(([lon,lat])=>vertex(lon,lat,height)));
    const surface=pickVolume(project(lower),project(upper),upper,1);
    if(surface)return surface;
  }
  // Runway/apron vectors are drawn on a field-specific plane after bridges.
  // Test the cached local paths to keep nearby bay water at sea level.
  if(cp>0){
    for(let i=orbitAirfields.length-1;i>=0;i--){
      const {field,entry,styles}=orbitAirfields[i],feet=is3D?airfieldElevation(field.id):0;
      const up=feet*.3048*k/(111319.49079327358*Math.cos(field.lat*radians));
      const f=(midY-y-sp*up)/cp;
      if(cam && Math.abs(f)>cam.clipDepth)continue;
      const point=world(x,y,f,feet,'airport',field.id),bbox=layouts.airports[field.id].bbox;
      if(point.lon<bbox[0] || point.lon>bbox[2] || point.lat<bbox[1] || point.lat>bbox[3])continue;
      const lx=point.lon-field.lon,ly=merc(field.lat)-merc(point.lat);
      for(const [kind,style] of Object.entries(styles)){
        if(style.opacity<.01 || (!showBuildings && (kind==='building'||kind==='terminal')))continue;
        for(const shape of entry.groups[kind]){
          const [l,t,r,b]=shape.bounds,pad=3/k;
          if(lx<l-pad || lx>r+pad || ly<t-pad || ly>b+pad)continue;
          if(shape.isPolygon){
            if(orbitPathContext.isPointInPath(shape.path,lx,ly,'evenodd'))return point;
          }else{
            orbitPathContext.lineWidth=(kind==='runway'?4:2)/k;
            if(orbitPathContext.isPointInStroke(shape.path,lx,ly))return point;
          }
        }
      }
    }
  }
  for(let i=orbitBridgeBatch.length-1;i>=0;i--){
    const {points,item,pxPerM}=orbitBridgeBatch[i],alt=item.altitude/.3048,a=points[0];
    if(item.type==='face'){
      if(contains(points))return world(x,y,faceDepth(points),alt,'bridge');
    }else if(item.type==='light'){
      if(Math.hypot(x-a.x,y-a.y)<=clamp(2.7*(.74+Math.sqrt(pxPerM)*.84),1.1,4.6))
        return world(a.x,a.y,a.f,alt,'bridge');
    }else{
      const width=clamp(item.widthM*pxPerM,.8,14);
      for(let j=1;j<points.length;j++){
        const a=points[j-1],b=points[j],dx=b.x-a.x,dy=b.y-a.y;
        const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
        const sx=a.x+t*dx,screenY=a.y+t*dy;
        if(Math.hypot(x-sx,y-screenY)<=width*.5+1)
          return world(sx,screenY,a.f+t*(b.f-a.f),alt,'bridge');
      }
    }
  }
  for(let i=orbitCityBatch.length-1;i>=0;i--){
    const entry=orbitCityBatch[i],b=entry.b,reach=b.radius*k+1;
    if(Math.abs(x-entry.x)>reach || y>entry.y+reach || y<entry.y-sp*entry.z-reach)continue;
    const ground=(is3D && showTerrain?b.ground:0)+b.base,unit=cityStructures.unit*k;
    if(b.sutro){
      for(const {a,c,width} of (entry.strokes||[]).slice().reverse()){
        const dx=c.x-a.x,dy=c.y-a.y,t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
        const px=a.x+t*dx,py=a.y+t*dy;
        if(Math.hypot(x-px,y-py)<=width/2+1)
          return world(px,py,a.f+t*(c.f-a.f),(ground+a.up+t*(c.up-a.up))/.3048,'landmark','sutro-tower');
      }
      continue;
    }
    function ringAt(r,height,ratio=1,floor=null){
      const ring=[];
      for(let j=0;j<r.length;j+=2){
        const dx=(r[j]-b.u)*unit*ratio,dy=-(r[j+1]-b.v)*unit*ratio;
        const f=sy*dx+cy*dy;
        const up=floor?floor[j/2]:height;
        ring.push({x:entry.x+cy*dx-sy*dy,y:entry.y-cp*f-sp*up*b.m*k,f:entry.f+f});
      }
      return ring;
    }
    const wallHeight=b.h-b.roof,roof=b.rings.map(r=>ringAt(r,wallHeight)),wallAlt=(ground+wallHeight)/.3048;
    if(b.style&6 && b.roof*b.m*k*sp>1){
      const crown=ringAt(b.rings[0],b.h,b.style&2?.025:.52),rim=roof[0];
      let nearest=Infinity;
      for(let j=0,n=rim.length-1;j<rim.length;n=j++){
        const band=[rim[n],rim[j],crown[j],crown[n]];
        if(contains(band))nearest=Math.min(nearest,faceDepth(band));
      }
      if(Number.isFinite(nearest))return world(x,y,nearest,(ground+b.h)/.3048,'building');
    }
    const foundations=b.rings.map(r=>ringAt(r,0,1,is3D && showTerrain && !b.base?cityFoundationOffsets(b,r):null));
    const surface=pickVolume(foundations,roof,wallAlt,-1);
    if(surface)return surface;
  }
  if(is3D && showTerrain && cam.pitch>=8 && landformDepth){
    const xx=Math.floor(x*landformCanvas.width/W),yy=Math.floor(y*landformCanvas.height/H);
    const f=landformDepth[yy*landformCanvas.width+xx];
    if(Number.isFinite(f))return world(x,y,f,0,'terrain');
  }
  if(!cp)return null;
  const forward=(midY-y)/cp;
  if(cam && Math.abs(forward)>cam.clipDepth)return null;
  const ground=world(x,y,forward,0,'ground');
  for(let i=orbitBaseMarks.length-1;i>=0;i--){
    const {field,offsets:[l,t,r,b]}=orbitBaseMarks[i];
    if(is3D && r-l>8)continue; // Upright codes use the screen-space label bounds above.
    const mx=(ground.lon-field.lon)*k,my=(merc(field.lat)-merc(ground.lat))*k;
    if(mx>=l && mx<=r && my>=t && my<=b)
      return {lon:field.lon,lat:field.lat,alt:0,kind:'airport',id:field.id};
  }
  return ground;
}
