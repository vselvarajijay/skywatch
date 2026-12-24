// The perspective view samples the replay's geographic mask and elevation grid
// from the eye outward. Only the visible spans of each terrain column are painted.
const flightViewLandscape = {
  canvas:document.createElement('canvas'), image:null, depth:null,
  local:null, wide:null, width:0, height:0, screenWidth:0, screenHeight:0,
};

function flightLandTexture(regional,lon,lat){
  const g=landformGrid, bounds=geo.bbox;
  const west=regional?g.west:Math.floor(lon)-2;
  const east=regional?bounds[2]:west+5;
  const south=regional?bounds[1]:Math.max(-84,Math.floor(lat)-2);
  const north=regional?bounds[3]:Math.min(85,south+5);
  const w=regional?g.width:640,h=regional?g.height:640;
  const top=merc(north),bottom=merc(south),kx=(w-1)/(east-west),ky=(h-1)/(top-bottom);
  const sheet=document.createElement('canvas');sheet.width=w;sheet.height=h;
  const pen=sheet.getContext('2d',{willReadFrequently:true});
  function part(points,closed){
    for(let i=0;i<points.length;i++){
      const [lng,la]=points[i],x=(lng-west)*kx,y=(top-merc(la))*ky;
      if(i)pen.lineTo(x,y);else pen.moveTo(x,y);
    }
    if(closed)pen.closePath();
  }
  // Red stores land coverage and green identifies highways.
  pen.fillStyle='#f00';
  if(regional){
    pen.fill(projectLandMask(west,top,kx,ky,w,h),'evenodd');
    pen.strokeStyle='#ff0';pen.lineWidth=.7;
    pen.beginPath();for(const line of geo.roads)part(line,false);pen.stroke();
  }else{
    const dataset=data.followGeography,step=dataset.tileDegrees;
    for(let x=Math.floor(west/step)*step;x<east;x+=step){
      for(let y=Math.floor(south/step)*step;y<north;y+=step){
        const tile=dataset.tiles[(((x+180)%360+360)%360-180)+','+y];
        if(!tile)continue;
        for(const layer of ['land','lake','road','runway']){
          if(!tile[layer])continue;
          pen.fillStyle=layer==='land'?'#f00':'#000';pen.strokeStyle='#ff0';
          pen.lineWidth=layer==='runway'?1.2:.6;pen.beginPath();
          for(const row of tile[layer]){
            for(let i=0;i<row.length;i+=2){
              const px=(x+row[i]/dataset.coordinateScale-west)*kx;
              const py=(top-merc(y)-row[i+1]/dataset.coordinateScale)*ky;
              if(i)pen.lineTo(px,py);else pen.moveTo(px,py);
            }
            if(layer==='land'||layer==='lake')pen.closePath();
          }
          if(layer==='land'||layer==='lake')pen.fill('evenodd');else pen.stroke();
        }
      }
    }
  }
  const mask=pen.getImageData(0,0,w,h).data;
  let heights=null;
  if(regional){
    heights=g.heights.slice();
    // Bake terrain lighting and the observed settlement pattern onto the same
    // Mercator grid. Sampling these continuous fields avoids a checkerboard
    // of individual DEM cells or isolated bright sensor pixels from altitude.
    const reliefCanvas=document.createElement('canvas');
    reliefCanvas.width=w;reliefCanvas.height=h;
    const shadePen=reliefCanvas.getContext('2d',{willReadFrequently:true});
    shadePen.drawImage(terrain,0,0,w,h);
    const hillshade=shadePen.getImageData(0,0,w,h).data;
    for(let y=0;y<h;y++){
      const ry=Math.floor((nightGrid.top-top+y/ky)*nightGrid.rows);
      for(let x=0;x<w;x++){
        const i=y*w+x,j=i*4;
        mask[j+2]=clamp(126+(hillshade[j]-128)*.68-g.normalE[i]*.35+g.normalN[i]*.38,0,255);
        const rx=Math.floor((west+x/kx-nightGrid.west)*nightGrid.cols);
        mask[j+3]=rx>=0&&rx<nightGrid.width&&ry>=0&&ry<nightGrid.height?nightPixels[ry*nightGrid.width+rx]:0;
      }
    }
    // No radiance survey covers Dulles. The density of mapped major roads is a
    // representative estimate of settlement there.
    if(iadActive){
      const street=document.createElement('canvas');street.width=w;street.height=h;
      const ink=street.getContext('2d',{willReadFrequently:true});
      const {origin,resolution,tileSize}=cityRoads.meta;
      ink.strokeStyle='#fff';ink.lineWidth=1;ink.beginPath();
      for(const [i,j,...groups] of cityRoads.tiles)for(const packed of groups){
        if(!packed)continue;
        const bytes=atob(packed);let at=0;
        const uint=()=>{let n=0,shift=0,b;do{b=bytes.charCodeAt(at++);n|=(b&127)<<shift;shift+=7;}while(b&128);return n;};
        const delta=()=>{const n=uint();return (n>>>1)^-(n&1);};
        while(at<bytes.length){
          const count=uint();uint();let x=i*tileSize+uint(),y=j*tileSize+uint();
          for(let p=0;p<count;p++){
            if(p){x+=delta();y+=delta();}
            const px=(origin[0]+x/resolution-west)*kx,py=(top-origin[1]-y/resolution)*ky;
            if(p)ink.lineTo(px,py);else ink.moveTo(px,py);
          }
        }
      }
      ink.stroke();
      // Three box passes approximate a 1.3 km blur on every browser.
      const drawn=ink.getImageData(0,0,w,h).data;
      let density=new Float32Array(w*h),other=new Float32Array(w*h);
      for(let i=0;i<w*h;i++)density[i]=drawn[i*4+3];
      const reach=4;
      for(let pass=0;pass<3;pass++)for(const [step,along,across,skip] of [[1,w,h,w],[w,h,w,1]]){
        for(let q=0;q<across;q++){
          let sum=0;const first=q*skip;
          for(let p=-reach;p<along;p++){
            if(p+reach<along)sum+=density[first+(p+reach)*step];
            if(p-reach-1>=0)sum-=density[first+(p-reach-1)*step];
            if(p>=0)other[first+p*step]=sum/(2*reach+1);
          }
        }
        [density,other]=[other,density];
      }
      for(let i=0;i<w*h;i++)mask[i*4+3]=clamp((density[i]-9)*4.2,0,215);
    }
    // DEM cells cover hundreds of metres. Runway profiles use the published
    // field elevation so a coarse hillside cell can't swallow a ground camera.
    for(const field of geo.airports){
      const box=layouts.airports[field.id]?.bbox;
      if(!box || !field.runways?.length)continue;
      const elevation=data.fieldElevations[field.id];
      if(!Number.isFinite(elevation))continue;
      for(const ends of field.runways){
        const [a,b]=ends,ax=(a[0]-west)*kx,ay=(top-merc(a[1]))*ky;
        const bx=(b[0]-west)*kx,by=(top-merc(b[1]))*ky,dx=bx-ax,dy=by-ay;
        for(let y=Math.max(0,Math.floor(Math.min(ay,by)-2));y<=Math.min(h-1,Math.ceil(Math.max(ay,by)+2));y++){
          for(let x=Math.max(0,Math.floor(Math.min(ax,bx)-2));x<=Math.min(w-1,Math.ceil(Math.max(ax,bx)+2));x++){
            const t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1),0,1);
            if((x-ax-dx*t)**2+(y-ay-dy*t)**2<3)heights[y*w+x]=Math.round(elevation*.3048);
          }
        }
      }
    }
  }
  const gFine=cityElevationGrid;
  const detail=regional?{
    grid:gFine,x0:(west-gFine.west)*gFine.colsPerDegree,y0:(gFine.northMerc-top)*gFine.rowsPerDegree,
    kx:gFine.colsPerDegree/kx,ky:gFine.rowsPerDegree/ky
  }:null;
  return {west,east,north,south,top,kx,ky,w,h,mask,heights,detail};
}

// The regional DEM is several hundred metres per cell. Use a separate detailed
// shoreline cutout around the eye so an approach over the Bay has crisp water
// edges even where the elevation samples are flat.
function flightViewCoast(texture,camera){
  const cx=Math.floor(camera.lon*5)/5+.1,cy=Math.floor(camera.lat*5)/5+.1;
  const current=flightViewLandscape.coast;
  if(current && current.cx===cx && current.cy===cy)return current;
  const size=1024,scale=size/.52,west=cx-.26,north=merc(cy)+.26;
  const tile=document.createElement('canvas');tile.width=tile.height=size;
  const pen=tile.getContext('2d',{willReadFrequently:true});pen.fillStyle='white';
  pen.fill(projectLandMask(west,north,scale,scale,size,size),'evenodd');
  return flightViewLandscape.coast={cx,cy,size,data:pen.getImageData(0,0,size,size).data,
    x0:(texture.west-west)*scale,y0:(north-texture.top)*scale,kx:scale/texture.kx,ky:scale/texture.ky};
}

function flightViewTerrainOccluded(x,y,z){
  const layer=flightViewLandscape;
  if(!layer.depth || x<0||y<0||x>=layer.screenWidth||y>=layer.screenHeight)return false;
  const i=Math.floor(y*layer.height/layer.screenHeight)*layer.width+Math.floor(x*layer.width/layer.screenWidth);
  return z>layer.depth[i]+Math.max(65,z*.08);
}

// A positive ratio asks for the full-resolution GPU picture at that density.
function paintFlightTerrain(ctx,camera,W,H,ratio=0){
  const layer=flightViewLandscape,regional=withinDetailedGeography(camera.lon,camera.lat);
  if(regional && !layer.local)layer.local=flightLandTexture(true);
  if(!regional && (!layer.wide || camera.lon<layer.wide.west+.8 || camera.lon>layer.wide.east-.8 ||
    camera.lat<layer.wide.south+.8 || camera.lat>layer.wide.north-.8))layer.wide=flightLandTexture(false,camera.lon,camera.lat);
  const a=regional?layer.local:layer.wide;
  const w=Math.max(1,Math.min(620,Math.ceil(W*.72))),h=Math.max(1,Math.round(H*w/W));
  const buffers=camera.renderBuffers??layer;
  const raster=buffers.canvas;
  if(buffers.width!==w || buffers.height!==h){
    raster.width=buffers.width=w;raster.height=buffers.height=h;
    buffers.context=raster.getContext('2d');buffers.image=buffers.context.createImageData(w,h);
    buffers.colors=new Uint32Array(buffers.image.data.buffer);buffers.depth=new Float32Array(w*h);
  }
  // Both promo viewpoints share geographic textures. The current depth sheet
  // is also the one used for traffic and structure occlusion after this pass.
  if(buffers!==layer)Object.assign(layer,buffers);
  layer.screenWidth=W;layer.screenHeight=H;
  const lonScale=111319.49079327358*Math.cos(camera.lat*radians);
  const dir=camera.heading*radians,pitch=camera.pitch*radians;
  const coast=regional?flightViewCoast(a,camera):null;
  const settings={
    ux:(camera.lon-a.west)*a.kx,uy:(a.top-merc(camera.lat))*a.ky,
    eastToGrid:a.kx/lonScale,northToGrid:-a.ky/lonScale,eye:camera.alt*.3048,
    sinH:Math.sin(dir),cosH:Math.cos(dir),sinP:Math.sin(pitch),cosP:Math.cos(pitch),
    focal:camera.focal*w/W,near:camera.near,heights:showTerrain&&a.heights,
    maximum:landformGrid.maximum,lightScale:Math.sqrt(nightIntensity),regional,night:nightLights,roads:showRoads,
  };
  if(!flightTerrainWasm.render(layer,a,coast,settings))rasterFlightTerrainJs(layer,a,coast,settings);
  const painted=ratio>0 && flightSceneryGpu.render(ctx,camera,W,H,layer,a,coast,settings,ratio);
  if(!painted){
    layer.context.putImageData(layer.image,0,0);
    ctx.drawImage(raster,0,0,W,H);
  }
  return painted;
}

const flightTerrainSamples={distance:[],fog:[]};
function rasterFlightTerrainJs(layer,a,coast,settings){
  const {ux,uy,eastToGrid,northToGrid,eye,sinH,cosH,sinP,cosP,focal,near,
    heights,maximum,lightScale,regional,night,roads}=settings;
  const w=layer.width,h=layer.height,mask=a.mask;
  layer.colors.fill(0);layer.depth.fill(Infinity);
  const fogColor=night?[56,70,83]:[155,177,181];
  // Front-to-back heightfield traversal. Horizontal ray spacing increases with
  // distance. All columns sample the same distances and atmospheric attenuation.
  const bottomSlope=h/(2*focal);
  const start=Math.max(2,(eye-(heights?maximum:0))*(cosP+bottomSlope*sinP)/Math.max(.05,bottomSlope*cosP-sinP)*.95);
  const {distance,fog:fogFactors}=flightTerrainSamples;
  let count=0;
  for(let d=start;d<125000;d=d*(eye>600?1.024:1.043)+2){
    distance[count]=d;
    fogFactors[count++]=1-Math.exp(-d/(night?34000:68000));
  }
  for(let x=0;x<w;x++){
    const slope=(x+.5-w/2)/focal;
    let limit=h;
    let previousR=0,previousG=0,previousB=0;
    for(let sample=0;sample<count && limit>0;sample++){
      const d=distance[sample];
      const baseDepth=d*cosP-eye*sinP;
      let lateral=slope*baseDepth;
      let px=ux+(sinH*d+cosH*lateral)*eastToGrid;
      let py=uy+(cosH*d-sinH*lateral)*northToGrid;
      let ix=Math.floor(px),iy=Math.floor(py);
      if(ix<0||iy<0||ix>=a.w-1||iy>=a.h-1)continue;
      let index=iy*a.w+ix;
      let elevation=0,fineShade=false,gx=0,gy=0;
      if(heights){
        let i=index, stride=a.w, dem=heights, fx=px-ix, fy=py-iy;
        const detail=a.detail;
        if(detail){
          const u=detail.x0+px*detail.kx,v=detail.y0+py*detail.ky,g=detail.grid;
          if(u>=0 && v>=0 && u<g.width-1 && v<g.height-1){
            stride=g.width;dem=g.heights;i=Math.floor(v)*stride+Math.floor(u);
            fx=u-Math.floor(u);fy=v-Math.floor(v);fineShade=true;
          }
        }
        const za=dem[i],zb=dem[i+1],zc=dem[i+stride],zd=dem[i+stride+1];
        elevation=(1-fy)*(za+fx*(zb-za))+fy*(zc+fx*(zd-zc));
        if(fineShade){
          gx=((1-fy)*(zb-za)+fy*(zd-zc))*eastToGrid*detail.kx;
          gy=((1-fx)*(zc-za)+fx*(zd-zb))*(-northToGrid)*detail.ky;
        }
        // A pitched camera's vertical screen plane also depends on elevation.
        lateral=slope*elevation*sinP;
        px+=cosH*lateral*eastToGrid;py-=sinH*lateral*northToGrid;
        ix=Math.floor(px);iy=Math.floor(py);
        if(ix<0||iy<0||ix>=a.w-1||iy>=a.h-1)continue;
        index=iy*a.w+ix;
      }
      const up=elevation-eye,depth=cosP*d+sinP*up;
      if(depth<=near)continue;
      const row=Math.max(0,Math.round(h/2-focal*(cosP*up-sinP*d)/depth));
      if(row>=limit)continue;
      const fx=px-ix,fy=py-iy,tl=(1-fx)*(1-fy),tr=fx*(1-fy),bl=(1-fx)*fy,br=fx*fy;
      const j=index*4,bj=j+a.w*4;
      const channel=c=>tl*mask[j+c]+tr*mask[j+4+c]+bl*mask[bj+c]+br*mask[bj+4+c];
      let land=channel(0)/255;
      if(coast){
        const cx=coast.x0+px*coast.kx,cy=coast.y0+py*coast.ky,s=coast.size;
        if(cx>=0&&cy>=0&&cx<s-1&&cy<s-1){
          const tx=cx|0,ty=cy|0,rx=cx-tx,ry=cy-ty,m=(ty*s+tx)*4,dc=coast.data;
          land=((1-ry)*((1-rx)*dc[m+3]+rx*dc[m+7])+ry*((1-rx)*dc[m+s*4+3]+rx*dc[m+s*4+7]))/255;
        }
      }
      const road=roads?channel(1)/255:0;
      const urban=regional?channel(3)/255:0;
      let shade=heights?(channel(2)-126)*.75:0;
      if(fineShade){
        const incidence=(-gx*sceneLight.east+gy*sceneLight.north+sceneLight.up)/Math.sqrt(1+gx*gx+gy*gy);
        shade=clamp(74*sceneLight.direct*(incidence-sceneLight.up),-42,52);
      }
      const reliefTone=(night?.38:1)*shade,lights=urban*lightScale;
      const fog=fogFactors[sample];
      let r=night?15+land*(13+reliefTone+lights*50)+road*22:34+land*(45+reliefTone+urban*35)+road*18;
      let green=night?30+land*(7+reliefTone+lights*33)+road*18:77+land*(17+reliefTone+urban*17)+road*15;
      let b=night?39+land*(reliefTone+lights*8)+road*9:90+land*(-18+reliefTone+urban*30)+road*14;
      r+=fog*(fogColor[0]-r);green+=fog*(fogColor[1]-green);b+=fog*(fogColor[2]-b);
      if(limit===h){previousR=r;previousG=green;previousB=b;}
      const span=limit-row;
      for(let y=row;y<limit;y++){
        const i=y*w+x,t=(y-row)/span;
        layer.colors[i]=(255<<24)|(((b+t*(previousB-b))|0)<<16)|(((green+t*(previousG-green))|0)<<8)|((r+t*(previousR-r))|0);
        layer.depth[i]=depth;
      }
      previousR=r;previousG=green;previousB=b;
      limit=row;
    }
  }
}

function flightSurfaceRenderer(ctx,camera,W,H){
  const zmin=camera.near,f=camera.focal;
  // Clip before perspective division. Departures and taxi paths routinely
  // put both the eye and a runway threshold inside a pavement polygon.
  function intersect(a,b,t){return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t};}
  function visibleRing(points){
    let front=false,left=false,right=false,above=false,below=false;
    const xlim=W/(2*f),ylim=H/(2*f);
    for(const p of points){
      front ||= p.z>=zmin;left ||= p.x>=-p.z*xlim;right ||= p.x<=p.z*xlim;
      above ||= p.y<=p.z*ylim;below ||= p.y>=-p.z*ylim;
    }
    if(!front||!left||!right||!above||!below)return false;
    let last=points[points.length-1],penDown=false;
    function add(p){
      const q=camera.toScreen(p);
      if(penDown)ctx.lineTo(q.x,q.y);else{ctx.moveTo(q.x,q.y);penDown=true;}
    }
    for(const pt of points){
      if((pt.z>=zmin)!==(last.z>=zmin))add(intersect(last,pt,(zmin-last.z)/(pt.z-last.z)));
      if(pt.z>=zmin)add(pt);last=pt;
    }
    ctx.closePath();return penDown;
  }
  function polygon(rings,alt,fill,stroke){
    ctx.beginPath();let visible=false;
    for(const ring of rings)if(ring.length>=3 && visibleRing(ring.map(p=>camera.toView(p[0],p[1],alt))))visible=true;
    if(!visible)return;
    ctx.fillStyle=fill;ctx.fill('evenodd');
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=.65;ctx.stroke();}
  }
  function line(a,b,alt,color,lineWidth){
    let from=camera.toView(a[0],a[1],alt),to=camera.toView(b[0],b[1],alt);
    if(from.z<zmin && to.z<zmin)return;
    if(from.z<zmin)from=intersect(from,to,(zmin-from.z)/(to.z-from.z));
    else if(to.z<zmin)to=intersect(to,from,(zmin-to.z)/(from.z-to.z));
    const p=camera.toScreen(from),q=camera.toScreen(to);
    if((p.x<0&&q.x<0)||(p.x>W&&q.x>W)||(p.y<0&&q.y<0)||(p.y>H&&q.y>H))return;
    ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);
    ctx.strokeStyle=color;ctx.lineWidth=lineWidth;ctx.stroke();
  }
  function face(points,color){
    ctx.beginPath();
    if(!visibleRing(points))return;
    ctx.fillStyle=color;ctx.fill();
  }
  return {polygon,line,face};
}

// Perspective roads share the centerline, sampled grade and curb-width data
// with the map. Project local streets when their width resolves at this depth.
const flightRoadWorld=new WeakMap();
function flightRoadPoints(road){
  let points=flightRoadWorld.get(road);
  if(points)return points;
  points=new Float64Array(road.coords.length);
  for(let i=0;i<points.length;i+=3){
    const n=road.coords[i+1];
    points[i]=road.coords[i];points[i+1]=Math.atan(Math.sinh(n*radians))/radians;
    points[i+2]=road.coords[i+2]*111319.49/Math.cosh(n*radians)/.3048;
  }
  flightRoadWorld.set(road,points);
  return points;
}

function paintFlightRoads(ctx,camera,W,H,detailed=false){
  if(!showRoads || !withinDetailedGeography(camera.lon,camera.lat))return;
  const north=merc(camera.lat),degree=111319.49*Math.cos(camera.lat*radians);
  const angle=camera.heading*radians,se=Math.sin(angle),cn=Math.cos(angle);
  const pitch=camera.pitch*radians,sp=Math.sin(pitch),cp=Math.cos(pitch);
  const focal=camera.focal,spread=W/(2*focal),clip=camera.near;
  const localReach=clamp(focal*9,2200,7000),reach=[21000,15500,8500,localReach*1.35,localReach];
  const shade=nightLights?['#b49f71','#91927e','#697b7b','#566868','#4b5a5e']:
    ['#bfc0b1','#a5aa9e','#929c97','#8f9a95','#838f89'];
  if(detailed && !nightLights)shade.splice(0,5,'#a6a59d','#8f908b','#7d7f7d','#72757a','#6d7074');
  const alpha=detailed?[.62,.50,.42,.36,.36]:[.75,.66,.61,.56,.55],hairline=[1.12,.84,.68,.58,.48];
  function inCone(x,y,r,distance){
    const east=(x-camera.lon)*degree,n=(y-north)*degree,forward=east*se+n*cn;
    // Expand the frustum by the feature's bounding circle. Keep segments
    // crossing a screen edge even when both original endpoints are outside.
    return forward+r>0 && forward-r<distance && Math.abs(east*cn-n*se)<=Math.max(0,forward)*spread+r*(1+spread);
  }
  const tileRadius=(roadGrid.step*.5+.0051)*Math.SQRT2*degree;
  const nearby=roadGrid.tiles.filter(t=>inCone(t.x,t.y,tileRadius,reach[0]));
  ctx.save();ctx.lineCap='round';
  for(let kind=4;kind>=0;kind--){
    const path=new Path2D(),surface=new Path2D();
    for(const tile of nearby){
      if(!tile.groups[kind] || !inCone(tile.x,tile.y,tileRadius,reach[kind]))continue;
      for(const road of roadGrid.geometries(tile,kind)){
        if(!inCone(road.x,road.y,road.r*degree,reach[kind]))continue;
        const points=flightRoadPoints(road);
        let prev=camera.toView(points[0],points[1],showTerrain?points[2]:0);
        for(let j=3;j<points.length;j+=3){
          let a=prev,b=camera.toView(points[j],points[j+1],showTerrain?points[j+2]:0);
          prev=b;
          if((a.z<=clip && b.z<=clip) || (showBridges && road.deckMask?.[j/3]))continue;
          if(a.z<clip || b.z<clip){
            const t=(clip-a.z)/(b.z-a.z);
            const cut={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:clip};
            if(a.z<clip)a=cut;else b=cut;
          }
          const pa=camera.toScreen(a),pb=camera.toScreen(b);
          if(Math.max(pa.x,pb.x)<-15 || Math.min(pa.x,pb.x)>W+15 ||
             Math.max(pa.y,pb.y)<-15 || Math.min(pa.y,pb.y)>H+15)continue;
          const ax=clamp(pa.x,0,W-1),ay=clamp(pa.y,0,H-1);
          const bx=clamp(pb.x,0,W-1),by=clamp(pb.y,0,H-1);
          if(flightViewTerrainOccluded(ax,ay,a.z) || flightViewTerrainOccluded(bx,by,b.z))continue;
          const middleDepth=2*a.z*b.z/(a.z+b.z);
          if(flightViewTerrainOccluded((ax+bx)/2,(ay+by)/2,middleDepth))continue;
          path.moveTo(pa.x,pa.y);path.lineTo(pb.x,pb.y);
          if(road.widthM*focal/Math.min(a.z,b.z)<1.1)continue;
          // Offset the centerline horizontally, then project each edge. This
          // preserves a street's perspective taper and avoids a screen-wide
          // stroke on a road viewed edge-on from the ground.
          const side=b.x-a.x,forward=cp*(b.z-a.z)-sp*(b.y-a.y);
          const factor=road.widthM*.5/(Math.hypot(side,forward)||1);
          const dx=forward*factor,dy=sp*side*factor,dz=-cp*side*factor;
          const corner=(v,sign,line)=>{
            const z=Math.max(clip,v.z+sign*dz),k=focal/z;
            const x=W/2+(v.x+sign*dx)*k,y=H/2-(v.y+sign*dy)*k;
            if(line)surface.lineTo(x,y);else surface.moveTo(x,y);
          };
          // Fills close each quad implicitly; an explicit close is costly here.
          corner(a,1,false);corner(b,1,true);corner(b,-1,true);corner(a,-1,true);
        }
      }
    }
    ctx.fillStyle=ctx.strokeStyle=shade[kind];ctx.globalAlpha=alpha[kind];
    ctx.fill(surface);ctx.lineWidth=hairline[kind];ctx.stroke(path);
  }
  ctx.restore();
}

function paintFlightAirfields(ctx,camera,W,H){
  const painter=flightSurfaceRenderer(ctx,camera,W,H);
  const cos=Math.cos(camera.lat*radians),night=nightLights;
  const distance=(lon,lat)=>111320*Math.hypot(((lon-camera.lon+540)%360-180)*cos,lat-camera.lat);
  const fields=[];
  for(const field of geo.airports){
    const d=distance(field.lon,field.lat);
    if(d>49000)continue;
    const feet=airfieldElevation(field.id),center=camera.toView(field.lon,field.lat,feet);
    const radius=4500;
    if(center.z< -radius || Math.abs(center.x)>Math.max(0,center.z)*W/(2*camera.focal)+radius)continue;
    fields.push({field,feet,d});
  }
  fields.sort((a,b)=>b.d-a.d);
  for(const {field,feet,d} of fields){
    // A hidden runway centre can still have a tower visible above the ridge.
    // Retain the field for per-face terrain testing in the structure pass.
    if(d>6000){
      const s=camera.project(field.lon,field.lat,feet);
      if(s&&flightViewTerrainOccluded(s.x,s.y,s.z))continue;
    }
    const features=layouts.airports[field.id]?.features||[];
    for(const kind of ['apron','taxiway','runway']){
      if(d>(kind==='runway'?49000:13000))continue;
      const fill=kind==='runway'?(night?'#29343d':'#495253'):kind==='taxiway'?(night?'#303a40':'#7b8077'):(night?'#373e42':'#858b82');
      for(const feature of features){
        if(feature.kind!==kind)continue;
        const geometry=feature.geometry;
        const stroke=kind==='runway'?(night?'#b0c0b2':'#bfcbc0'):null;
        if(geometry.type==='Polygon')painter.polygon(geometry.coordinates,feet,fill,stroke);
        else if(geometry.type==='MultiPolygon')for(const poly of geometry.coordinates)painter.polygon(poly,feet,fill,stroke);
        else if(geometry.type==='LineString'){
          for(let i=1;i<geometry.coordinates.length;i++)painter.line(geometry.coordinates[i-1],geometry.coordinates[i],feet,fill,kind==='runway'?2:1);
        }
      }
    }
    for(const [a,b] of field.runways||[]){
      const dx=b[0]-a[0],dy=b[1]-a[1],length=111320*Math.hypot(dx*cos,dy);
      if(length<1)continue;
      const t=(s)=>[a[0]+dx*s/length,a[1]+dy*s/length];
      if(d>18000){painter.line(a,b,feet,'#bbc3b2',.8);continue;}
      // White dashed markings stay a constant physical size along the strip.
      if(d>7000)for(let s=35;s<length-35;s+=64)painter.line(t(s),t(Math.min(s+24,length-25)),feet,night?'#c3c9ae':'#e3e2d1',1.35);
    }
    if(field.id==='SFO' && d<4000){
      const paint=night?'#968965':'#d3bd78';
      for(const stand of sfoApron.stands){
        const line=stand.line,a=line[0];
        if(distance(a[0],a[1])>1300)continue;
        for(let i=1;i<line.length;i++)painter.line(line[i-1],line[i],feet,paint,.85);
      }
    }
  }

  for(const {field,feet,d} of fields)if(d<7000)paintFlightRunwayMarkings(ctx,painter,camera,field,feet);
  return fields;
}

function paintFlightViewScenery(ctx,camera,width,height,fog,ratio=1){
  const horizon=clamp(camera.horizonY,0,height);
  const sky=ctx.createLinearGradient(0,0,0,Math.max(1,horizon));
  const night=nightLights;
  sky.addColorStop(0,night?'#0b1623':'#375971');
  sky.addColorStop(.62,night?'#1f3041':'#74949e');
  sky.addColorStop(1,night?'#384653':'#9bb1b5');
  ctx.fillStyle=sky;ctx.fillRect(0,0,width,height);
  const floor=ctx.createLinearGradient(0,horizon,0,Math.max(horizon+1,height));
  floor.addColorStop(0,night?'#384653':'#9bb1b5');floor.addColorStop(.25,night?'#26323e':'#627c7f');
  floor.addColorStop(1,night?'#1b282d':'#3f5a61');
  ctx.fillStyle=floor;ctx.fillRect(0,horizon,width,height-horizon);
  const detailed=paintFlightTerrain(ctx,camera,width,height,ratio);
  // Match drawn scenery to the aerial perspective of the GPU landscape.
  const air=fog??(detailed?flightClearAir(camera):null);
  paintFlightRoads(ctx,camera,width,height,detailed);
  const fields=paintFlightAirfields(ctx,camera,width,height);
  const deckFog=detailed?flightFogDeck(time):null;
  if(fog && !deckFog)paintFlightSurfaceFog(ctx,camera,width,height,fog);
  const structures=createFlightStructureScene(ctx,camera,width,height);
  if(showBuildings){
    collectFlightCityBuildings(structures,camera,width,height);
    addFlightAirportStructures(structures,camera,width,height,fields);
  }
  if(showBridges)collectFlightBridges(structures,camera,width,height);
  structures.paint(air);
  if(deckFog)flightSceneryGpu.renderFog(ctx,width,height,deckFog);
  flightStructureScene=structures;
}
