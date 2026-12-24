// Overture polygons are kept in their original z14 vector-tile coordinate system.
// One detail file holds up to four adjacent tiles. Both HTTP and local-file
// replays load only the building data near the current camera.
const cityStructures = (() => {
  const unit=360/(16384*4096),step=360/8192;
  const detail=new Map(), tiles=new Map(), overview=new Map();
  const busy=new Set(), failed=new Set();
  let wanted=[],pendingPaint=false,version=0;
  for(const key of data.cityBuildings.tiles){
    const [x,y]=key.split('-').map(Number);
    tiles.set(key,{key,x:(x+.5)*step-180,n:180-(y+.5)*step});
  }
  function repaint(){
    version++;
    if(pendingPaint)return;
    pendingPaint=true;
    requestAnimationFrame(()=>{pendingPaint=false;baseKey='';draw();});
  }
  function record(rings,x0,n0,h,style,roof,base=0,parentGround,bounds){
    let left=Infinity,right=-Infinity,lo=Infinity,hi=-Infinity,area=0;
    for(const ring of rings){
      for(let i=0,j=ring.length-2;i<ring.length;j=i,i+=2){
        const x=ring[i],y=ring[i+1];
        left=Math.min(left,x);right=Math.max(right,x);lo=Math.min(lo,y);hi=Math.max(hi,y);
        area+=ring[j]*y-ring[j+1]*x;
      }
    }
    const u=(left+right)*.5,v=(lo+hi)*.5,l=x0+u*unit,n=n0-v*unit;
    const m=Math.cosh(n*radians)/111319.491,lat=Math.atan(Math.sinh(n*radians))/radians;
    const size=unit*Math.sqrt(Math.abs(area)*.5);
    if(bounds){bounds[0]=left;bounds[1]=lo;bounds[2]=right;bounds[3]=hi;}
    return {u,v,l,n,m,h,base,style,roof,rings,size,
      onBridge:bridgeContains(l,n),radius:unit*Math.hypot(right-left,hi-lo)*.5,
      ground:parentGround??Math.max(0,landformElevation(l,lat)||0),score:Math.max(size,(base+h)*m)};
  }
  async function read(encoded){
    const out=await decompress(encoded).arrayBuffer();
    const bytes=new Uint8Array(out),view=new DataView(out),group=[];let i=0;
    function uint(){let n=0,shift=0,b;do{b=bytes[i++];n|=(b&127)<<shift;shift+=7;}while(b&128);return n;}
    function signed(){const n=uint();return (n>>>1)^-(n&1);}
    while(i<bytes.length){
      const tx=view.getUint16(i,true),ty=view.getUint16(i+2,true),count=view.getUint32(i+4,true);i+=8;
      const x0=tx*4096*unit-180,n0=180-ty*4096*unit;
      const key=tx+'-'+ty,records=[],parts=cityBuildingParts.tiles[key],heights=cityBuildingParts.lidar?.[key];
      const bounds=(parts||heights)?[]:null;
      for(let j=0;j<count;j++){
        const h=uint()/2,style=uint(),roof=uint()/2,countR=uint(),rings=[];
        let x=0,y=0;
        for(let r=0;r<countR;r++){
          const np=uint(),p=new Int16Array(2*np);
          for(let v=0;v<p.length;v+=2){
            x+=signed();y+=signed();p[v]=x;p[v+1]=y;
          }
          rings.push(p);
        }
        const b=record(rings,x0,n0,h,style,roof,0,undefined,bounds);
        if(tx===2619 && ty===6333 && b.u===132.5 && b.v===3649 && h===298){
          b.sutro=sutroTowerModel(b);
          records.push(b);
          continue;
        }
        const footprint=bounds && bounds.join(',')+','+rings[0][0]+','+rings[0][1];
        if(heights && heights[footprint]){
          b.h=heights[footprint]*.5;
          b.score=Math.max(b.size,b.h*b.m);
        }
        const model=parts && parts[footprint];
        if(!model){records.push(b);continue;}
        // Each part keeps the same terrain datum as its parent.
        // The zero-top residual polygons preserve uncovered areas of that footprint.
        for(const [low,top,coords] of model){
          const base=low*.5,rise=top?(top-low)*.5:b.h;
          records.push(record(coords,x0,n0,rise,style&~6,0,base,b.ground));
        }
      }
      group.push({key:(tx>>1)+'-'+(ty>>1),x0,n0,x:x0+2048*unit,n:n0-2048*unit,records});
    }
    return group;
  }
  function next(){
    while(busy.size<3){
      const tile=wanted.find(t=>!busy.has(t.key)&&!detail.has(t.key)&&!failed.has(t.key));if(!tile)break;
      busy.add(tile.key);
      const script=document.createElement('script');
      script.async=true;script.src='city-buildings/'+tile.key+'.js';
      script.onload=()=>script.remove();
      script.onerror=()=>{script.remove();failed.add(tile.key);busy.delete(tile.key);next();};
      document.head.append(script);
    }
  }
  window.bayCityTileData=async(key,encoded)=>{
    try{
      const group=await read(encoded);
      detail.set(key,group);
      if(detail.size>48){
        const active=new Set(wanted.map(t=>t.key));
        for(const old of detail.keys())if(!active.has(old)){detail.delete(old);break;}
      }
      repaint();
    }catch(err){failed.add(key);console.error('Unable to decode city footprint tile',key,err);}
    finally{busy.delete(key);next();}
  };
  read(data.cityBuildings.overview).then(groups=>{
    for(const group of groups){
      if(!overview.has(group.key))overview.set(group.key,[]);
      overview.get(group.key).push(group);
    }
    repaint();
  }).catch(err=>console.error('Unable to decode regional building footprints',err));
  return {unit,step,detail,tiles,overview,get version(){return version;},load(list){wanted=list;next();}};
})();

// The roof stays level. Sample the terrain below each facade endpoint so that
// uphill walls shorten and downhill foundations reach the slope.
const cityFoundationRings=new WeakMap();
function cityFoundationOffsets(b,ring){
  let levels=cityFoundationRings.get(ring);
  if(levels)return levels;
  levels=new Float32Array(ring.length/2);
  for(let i=0;i<ring.length;i+=2){
    const lon=b.l+(ring[i]-b.u)*cityStructures.unit;
    const north=b.n-(ring[i+1]-b.v)*cityStructures.unit;
    const terrain=landformElevationAtMercator(lon,north);
    if(terrain!==null)levels[i/2]=Math.min(b.h-b.roof,Math.max(0,terrain)-b.ground);
  }
  cityFoundationRings.set(ring,levels);
  return levels;
}

const cityShadowCanvas=document.createElement('canvas');
const cityShadowCtx=cityShadowCanvas.getContext('2d');

// Illustrative rooms are anchored to physical floors and facade segments.
// Perspective changes their projected size, while the occupied bays stay put.
function paintNightWindows(ctx,wall,heightPx,heightMetres,localGlow) {
  const {ax,ay,bx,by,metres,seed}=wall;
  const span=Math.abs(bx-ax);
  if(nightIntensity<=0 || span<1.5 || heightPx<2.5 || localGlow<.015 || metres<3)return;
  const floors=Math.max(1,Math.round(heightMetres/3.55));
  const bays=Math.max(1,Math.floor(metres/3.2));
  const story=heightPx/floors;
  const rowStride=2**Math.max(0,Math.ceil(Math.log2(1.7/story)));
  // At street zoom a wing can be several hundred metres long.
  const wings=Math.min(8,Math.ceil(bays/10));
  const sizeFade=Math.min(1,(span-1.5)/3,(heightPx-2.5)/4);
  const alpha=sizeFade*Math.min(1,story/.85)*(.37+.75*localGlow)*Math.pow(nightIntensity,.52);
  if(alpha<.035)return;
  ctx.strokeStyle=(seed%9<2?'rgba(151,174,178,':'rgba(204,173,119,')+alpha+')';
  ctx.lineWidth=Math.min(4,Math.max(.67,story*.36));ctx.beginPath();
  for(let floor=floors>1?1:0;floor<floors;floor+=rowStride){
    for(let wing=0;wing<wings;wing++){
      // Hash integer addresses to distribute occupied rooms from floor to floor.
      let h=seed^Math.imul(floor+1,0x9e3779b1)^Math.imul(wing+3,0x85ebca6b);
      h=Math.imul(h^(h>>>16),0x45d9f3b);h=(h^(h>>>16))>>>0;
      if((h&255)>36+localGlow*100)continue;
      const startBay=Math.floor(wing*bays/wings),endBay=Math.floor((wing+1)*bays/wings);
      const count=Math.min(endBay-startBay,1+((h>>>8)%3));
      const first=startBay+(h>>>12)%Math.max(1,endBay-startBay-count+1);
      const left=(first+.17)/bays,right=(first+count-.17)/bays;
      const up=(floor+.55)*story;
      ctx.moveTo(ax+(bx-ax)*left,ay+(by-ay)*left-up);
      ctx.lineTo(ax+(bx-ax)*right,ay+(by-ay)*right-up);
    }
  }
  ctx.stroke();
}

function paintCityBuildings(ctx,camera,width,height,scale){
  if(scale<530)return;
  const mode3=Boolean(camera),pitch=(camera?.pitch||0)*radians,yaw=(camera?.yaw||0)*radians;
  const sp=Math.sin(pitch),cp=Math.cos(pitch),sy=Math.sin(yaw),cy=Math.cos(yaw);
  const depthLimit=camera?.clipDepth??Infinity,midY=camera?.groundCenterY??height/2;
  const terrainOn=mode3 && showTerrain,units=cityStructures.unit*scale;
  const city=cityStructures,sight=[],visible=[];
  const meterAtCenter=Math.cosh(centerY*radians)*scale/111319.491;
  const headroom=sp*(terrainOn?landformGrid.maximum+340:340)*meterAtCenter;
  function inFrame(l,n,pad){
    const dx=(l-centerX)*scale,dy=(n-centerY)*scale;
    const x=width/2+cy*dx-sy*dy,f=sy*dx+cy*dy,y=midY-cp*f,rad=pad*(Math.abs(cy)+Math.abs(sy));
    return x>=-rad && x<=width+rad && Math.abs(f)<=depthLimit+rad && y>=-rad*cp && y<=height+rad*cp+headroom;
  }
  const pad=city.step*.5*scale;
  for(const tile of city.tiles.values()){
    if(!inFrame(tile.x,tile.n,pad))continue;
    const dx=tile.x-centerX,dy=tile.n-centerY;
    sight.push({tile,distance:dx*dx+dy*dy});
  }
  sight.sort((a,b)=>a.distance-b.distance);
  const detailZoom=scale>=8800;
  city.load(detailZoom?sight.slice(0,32).map(s=>s.tile):[]);
  const level=Math.max(.75,Math.sqrt(950*650/(width*height)));
  const minimum=Math.max(.9,23000/scale)*level;
  const useTerrainMask=terrainOn && pitch>.28 && typeof landformOccluded==='function';
  for(const {tile} of sight){
    const fine=detailZoom && city.detail.has(tile.key);
    for(const group of (fine?city.detail:city.overview).get(tile.key)||[]){
      if(!inFrame(group.x,group.n,pad*.5))continue;
      for(const b of group.records){
        if(showBridges && scale>=1500 && b.onBridge)continue;
        const roofPx=b.h*b.m*scale,footPx=b.size*scale;
        if(Math.max(footPx,sp*roofPx)<minimum)continue;
        const dx=(b.l-centerX)*scale,dy=(b.n-centerY)*scale;
        const x=width/2+cy*dx-sy*dy,f=sy*dx+cy*dy,ground=(terrainOn?b.ground:0)+b.base;
        const y=midY-cp*f-sp*ground*b.m*scale,reach=b.radius*scale;
        if(x+reach<0||x-reach>width||y+reach<0||y-sp*roofPx-reach>height||Math.abs(f)>depthLimit+reach)continue;
        if(useTerrainMask && landformOccluded(x,y-sp*roofPx-1,f))continue;
        const rank=Math.max(footPx,roofPx*sp)*Math.min(1,.7+footPx*.23);
        visible.push({b,x,y,f,z:roofPx,rank,depth:f*sp-cp*ground*b.m*scale});
      }
    }
  }
  if(!visible.length)return;
  const budget=Math.min(6500,Math.max(2400,Math.round(width*height/110)));
  if(visible.length>budget){visible.sort((a,b)=>b.rank-a.rank);visible.length=budget;}
  visible.sort((a,b)=>b.depth-a.depth);
  orbitCityBatch=visible;
  const lat=Math.atan(Math.sinh(centerY*radians))/radians;
  const light=cityLight(time,centerX,lat),east=light.east,north=light.north;
  const shadowEast=-east/Math.max(light.up,.13),shadowNorth=-north/Math.max(light.up,.13);
  const shX=cy*shadowEast-sy*shadowNorth,shY=-cp*(sy*shadowEast+cy*shadowNorth);
  const px=(u,v)=>units*(cy*u+sy*v),py=(u,v)=>units*cp*(-sy*u+cy*v);
  ctx.save();ctx.lineJoin='round';
  // Cast complete swept footprints onto the local tangent plane. A shared
  // solid mask prevents adjacent shadows from acquiring double-dark seams.
  if(!nightLights && light.shadow>.01 && cp>.035){
    const raster=cityShadowCtx,shadowScale=Math.min(1,1050/width);
    const sw=Math.ceil(width*shadowScale),sh=Math.ceil(height*shadowScale);
    if(cityShadowCanvas.width!==sw||cityShadowCanvas.height!==sh){cityShadowCanvas.width=sw;cityShadowCanvas.height=sh;}
    raster.setTransform(shadowScale,0,0,shadowScale,0,0);raster.clearRect(0,0,width,height);
    raster.fillStyle='#020507';
    for(const {b,x,y,z} of visible){
      if(b.sutro || z<1.4 || b.size*scale<1.4)continue;
      raster.beginPath();
      // Project the top and bottom of raised wings separately onto the ground.
      const elevation=b.base*b.m*scale;
      const dx=z*shX,dy=z*shY,bottomX=elevation*shX,bottomY=elevation*(sp+shY);
      for(const p of b.rings){
        const coordinates=[];
        for(let i=0;i<p.length;i+=2)coordinates.push([x+px(p[i]-b.u,p[i+1]-b.v)+bottomX,y+py(p[i]-b.u,p[i+1]-b.v)+bottomY]);
        raster.moveTo(coordinates[0][0]+dx,coordinates[0][1]+dy);
        for(let j=1;j<coordinates.length;j++)raster.lineTo(coordinates[j][0]+dx,coordinates[j][1]+dy);
        raster.closePath();
        for(let j=0,k=coordinates.length-1;j<coordinates.length;k=j++){
          const [ax,ay]=coordinates[k],[bx,by]=coordinates[j];
          if((bx-ax)*dy-(by-ay)*dx>0)continue;
          raster.moveTo(bx,by);raster.lineTo(ax,ay);raster.lineTo(ax+dx,ay+dy);raster.lineTo(bx+dx,by+dy);raster.closePath();
        }
      }
      raster.fill();
    }
    ctx.save();ctx.globalAlpha*=.13+.57*light.shadow;ctx.drawImage(cityShadowCanvas,0,0,sw,sh,0,0,width,height);ctx.restore();
  }
  const rgb=(v,w=0)=>'rgb('+Math.round(v)+','+Math.round(v+2+w)+','+Math.round(v+3+2*w)+')';
  for(const entry of visible){
    const {b,x,y,z}=entry;
    if(b.sutro){drawSutroTower(ctx,entry,cy,sy,cp,sp,scale);continue;}
    const rise=z*sp,cap=b.roof*b.m*scale*sp;
    const large=b.size*scale>7,wallTop=rise-cap;
    const glass=Boolean(b.style&1),masonry=Boolean(b.style&8),metal=Boolean(b.style&16);
    const tonalSeed=(Math.round(b.u*3)+Math.round(b.v*7))%13-6;
    if(nightLights && b.radiance===undefined)
      b.radiance=nightRadiance(b.l,Math.atan(Math.sinh(b.n*radians))/radians);
    const glow=nightLights?b.radiance:0;
    const roofTone=b.style>>6?(b.style>>6)*2-9:tonalSeed;
    const tall=Math.min(1,Math.max(0,(b.h-15)/35));
    const roofPath=new Path2D(),walls=[];
    for(const p of b.rings){
      const foot=terrainOn && !b.base && wallTop>.55 ? cityFoundationOffsets(b,p):null;
      const points=[];
      for(let i=0;i<p.length;i+=2)points.push([x+px(p[i]-b.u,p[i+1]-b.v),y+py(p[i]-b.u,p[i+1]-b.v)]);
      for(let j=0,k=points.length-1;j<points.length;k=j++){
        const [ax,ay]=points[k],[bx,by]=points[j];
        if(j===0)roofPath.moveTo(bx,by-wallTop);else roofPath.lineTo(bx,by-wallTop);
        // MVT exterior rings run clockwise in screen space. The outward wall
        // faces the camera when its edge travels to the left on screen.
        if(wallTop>.55 && bx<ax-.05){
          const ex=p[2*j]-p[2*k],ey=p[2*j+1]-p[2*k+1],len=Math.hypot(ex,ey);
          const lit=nightLights ? .5+.5*(.42*ey-.90*ex)/(len||1) : Math.max(0,(east*ey+north*ex)/(len||1));
          const ayFoot=foot?ay-foot[k]*b.m*scale*sp:ay,byFoot=foot?by-foot[j]*b.m*scale*sp:by;
          const wall={ax,ay,bx,by,ayFoot,byFoot,lit};
          if(nightLights){
            wall.metres=len*city.unit/b.m;
            wall.seed=(Math.imul(Math.round(b.l*1e6),31)^Math.imul(Math.round(b.n*1e6),151)^Math.imul(p[2*j],761)^Math.imul(p[2*j+1],313))>>>0;
          }
          walls.push(wall);
        }
      }
      roofPath.closePath();
    }
    for(const wall of walls){
      const {ax,ay,bx,by,ayFoot,byFoot,lit}=wall;
      const color=27+20*light.ambient+(61+23*tall)*light.direct*lit+(glass?9:metal?6:0)+tall*7+tonalSeed*.55;
      const nightShade=11+9*lit+glow*7+tall*3+tonalSeed*.25;
      ctx.fillStyle=nightLights?rgb(nightShade,glass?5:3):masonry?'rgb('+Math.round(color+5)+','+Math.round(color+3)+','+Math.round(color+1)+')':rgb(color,glass?3:metal?2:0);
      ctx.beginPath();ctx.moveTo(ax,ayFoot);ctx.lineTo(bx,byFoot);ctx.lineTo(bx,by-wallTop);ctx.lineTo(ax,ay-wallTop);ctx.closePath();ctx.fill();
      const crop=ayFoot<ay-.5 || byFoot<by-.5;
      if(crop){ctx.save();ctx.clip();}
      if(nightLights){
        paintNightWindows(ctx,wall,wallTop,b.h-b.roof,glow);
        if(crop)ctx.restore();
        continue;
      }
      if(tall>.45 && wallTop>8 && Math.abs(bx-ax)>2){
        ctx.strokeStyle='rgba(161,177,180,'+(.10+.23*lit*light.direct)+')';ctx.lineWidth=.65;
        ctx.beginPath();ctx.moveTo(ax,ay-wallTop);ctx.lineTo(bx,by-wallTop);ctx.lineTo(bx,by);ctx.stroke();
      }
      if(large && wallTop>26 && Math.abs(bx-ax)>4){
        const spacing=Math.max(2.6,3.6*b.m*scale*sp);
        ctx.strokeStyle='rgba(15,25,29,.27)';ctx.lineWidth=Math.min(1,spacing*.2);ctx.beginPath();
        for(let h=spacing;h<wallTop-1;h+=spacing){ctx.moveTo(ax,ay-h);ctx.lineTo(bx,by-h);}ctx.stroke();
      }
      if(crop)ctx.restore();
    }
    const rooftop=nightLights?18+12*glow+tall*3:43+19*light.ambient+41*light.direct*light.up+Math.min(14,Math.sqrt(b.h)*.8);
    ctx.fillStyle=nightLights?rgb(rooftop+roofTone*.4,3):rgb(rooftop+roofTone+tall*6);ctx.fill(roofPath,'evenodd');
    if((b.style&6) && cap>1){
      // High-rise massing uses the mapped ring as its base. An inset crown
      // or single apex gives the two downtown landmarks their roof profile.
      const ratio=b.style&2?.025:.52,p=b.rings[0],roofPoints=[];
      for(let i=0;i<p.length;i+=2){
        const dx=px(p[i]-b.u,p[i+1]-b.v),dy=py(p[i]-b.u,p[i+1]-b.v);
        roofPoints.push([x+dx,y+dy-wallTop,x+dx*ratio,y+dy*ratio-rise]);
      }
      const bands=[];
      for(let j=0,k=roofPoints.length-1;j<roofPoints.length;k=j++){
        const a=roofPoints[k],b=roofPoints[j];
        bands.push({a,b,depth:(a[1]+b[1])/2});
      }
      bands.sort((a,b)=>a.depth-b.depth);
      for(const {a,b} of bands){
        ctx.fillStyle=nightLights?rgb(rooftop+(a[0]>b[0]?1:9),4):rgb(rooftop+(a[0]>b[0]?-3:8));ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.lineTo(b[2],b[3]);ctx.lineTo(a[2],a[3]);ctx.closePath();ctx.fill();
      }
    }
    if(large && cap<1 && b.size*scale>13){
      ctx.strokeStyle=nightLights?'rgba(116,145,157,'+(.08+.13*tall)+')':'rgba(180,192,197,'+(.17+.18*tall)+')';ctx.lineWidth=tall>.5?.8:.55;ctx.stroke(roofPath);
    }
  }
  ctx.restore();
}
