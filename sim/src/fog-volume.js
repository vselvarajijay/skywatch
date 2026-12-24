// Integrate translucent cloud and fog columns along the orthographic map's sightlines.
// Horizontal and vertical distances use the same scale as terrain and aircraft.
function createFogVolume(bounds,weather,heights){
  const [west,south,east,north]=bounds,northM=merc(north),southM=merc(south);
  const field=weather.stations.SFO,fieldNorth=merc(field.lat);
  const metersPerDegree=111319.490793*Math.cos(field.lat*radians);
  const gridWidth=144,gridHeight=Math.round(gridWidth*(northM-southM)/(east-west));
  const cellX=gridWidth/(east-west),cellY=gridHeight/(northM-southM);
  const colorCanvas=document.createElement('canvas');
  colorCanvas.width=gridWidth;colorCanvas.height=gridHeight;
  const colors=colorCanvas.getContext('2d',{willReadFrequently:true});
  const raster=document.createElement('canvas'),ink=raster.getContext('2d');
  const size=gridWidth*gridHeight;
  const tops=new Float32Array(size),cloudMass=new Float32Array(size);
  const terrain=new Float32Array(size);
  for(let y=0;y<gridHeight;y++)for(let x=0;x<gridWidth;x++)
    terrain[y*gridWidth+x]=Math.max(0,landformElevationAtMercator(west+(x+.5)/cellX,northM-(y+.5)/cellY)??0);

  // Keep mist close to the airport which reported it. This is a local visual
  // reconstruction; horizontal extent and depth are not station measurements.
  const stations=weather.reports.filter(r=>Number.isFinite(r.visibilityMi));
  let driftEast=0,driftNorth=0,last;
  const reports=stations.map(r=>{
    const wind=(r.windKt??0)*.514444,bearing=(r.windFromDeg??0)*radians;
    const vx=r.windVariable?0:-wind*Math.sin(bearing),vy=r.windVariable?0:-wind*Math.cos(bearing);
    if(last){
      driftEast+=(r.sec-last.sec)*(vx+last.vx)*.5;
      driftNorth+=(r.sec-last.sec)*(vy+last.vy)*.5;
    }
    const codes=r.raw.split(' RMK')[0];
    const fog=/\b(?:FZ|BC|MI|PR)?FG\b/.test(codes),mist=/\bBR\b/.test(codes);
    const mass=(fog?1:mist?.45:0)*Math.min(1,2/Math.max(.12,r.visibilityMi));
    last={sec:r.sec,vx,vy,mass,driftEast,driftNorth,range:Math.log(Math.max(.125,r.visibilityMi)*1609.344)};
    return last;
  });
  function bankTop(seconds){
    // Heights in local pilot reports are MSL. A report constrains the model
    // at its time and fades smoothly over 45 minutes on either side.
    let sum=0,total=0,influence=0;
    for(const report of heights?.pilotTops??[]){
      if(!Number.isFinite(report.topFt))continue;
      const age=Math.abs(report.sec-seconds);
      if(age>=2700)continue;
      if(age<.001)return report.topFt*.3048;
      const t=age/2700,confidence=1-t*t*(3-2*t),weight=confidence/age;
      sum+=report.topFt*.3048*weight;total+=weight;influence=Math.max(influence,confidence);
    }
    return total?120+influence*(sum/total-120):120;
  }
  function stationAt(seconds){
    const i=reports.findLastIndex(r=>r.sec<=seconds);
    if(i<0)return null;
    const a=reports[i],b=reports[i+1]??a,dt=seconds-a.sec;
    const f=b===a?0:clamp(dt/(b.sec-a.sec),0,1),s=f*f*(3-2*f);
    const weight=a.mass+s*(b.mass-a.mass);
    if(weight<.001)return null;
    return {weight,top:bankTop(seconds),extinction:2.996/Math.exp(a.range+s*(b.range-a.range)),
      east:a.driftEast+dt*(a.vx+f*(b.vx-a.vx)*.5),
      north:a.driftNorth+dt*(a.vy+f*(b.vy-a.vy)*.5)};
  }
  const heightCache=new Map();
  function heightFrame(index){
    if(!heights?.frames[index] || heights.frames[index].sec!==weather.frames[index]?.sec)return null;
    if(heightCache.has(index))return heightCache.get(index);
    const raw=atob(heights.frames[index].topM),w=heights.width,h=heights.height;
    if(raw.length!==w*h*2)return null;
    const out=new Float32Array(size);
    for(let y=0;y<gridHeight;y++)for(let x=0;x<gridWidth;x++){
      const u=clamp((x+.5)*w/gridWidth-.5,0,w-1.00001),v=clamp((y+.5)*h/gridHeight-.5,0,h-1.00001);
      const ix=Math.floor(u),iy=Math.floor(v),fx=u-ix,fy=v-iy;
      let z=0,total=0;
      for(let j=0;j<2;j++)for(let k=0;k<2;k++){
        const at=2*((iy+j)*w+ix+k),value=raw.charCodeAt(at)+256*raw.charCodeAt(at+1);
        if(value>0 && value<2000){
          const part=(k?fx:1-fx)*(j?fy:1-fy);z+=value*part;total+=part;
        }
      }
      out[y*gridWidth+x]=total>=.45?z/total:0;
    }
    if(heightCache.size>=3)heightCache.delete(heightCache.keys().next().value);
    heightCache.set(index,out);return out;
  }
  function updateClouds(index,seconds,image){
    colors.clearRect(0,0,gridWidth,gridHeight);colors.drawImage(image,0,0,gridWidth,gridHeight);
    const pixels=colors.getImageData(0,0,gridWidth,gridHeight).data;
    const a=heightFrame(index),b=heightFrame(index+1);
    const t=b?clamp((seconds-weather.frames[index].sec)/(weather.frames[index+1].sec-weather.frames[index].sec),0,1):0;
    for(let i=0;i<size;i++){
      const za=a?.[i]??0,zb=b?.[i]??0;
      tops[i]=za && zb?za+(zb-za)*t:za||zb;
      const confidence=(za?1-t:0)+(zb?t:0);
      const p=i*4;
      // In the registered cloud images warm pixels carry the <2 km class.
      // The image also contains a cool class for high or unclassified cloud.
      const low=clamp((pixels[p]-pixels[p+2]+5)/22,0,1);
      cloudMass[i]=pixels[p+3]/255*confidence*low;
    }
  }
  function sample(grid,i,fx,fy){
    const a=grid[i],b=grid[i+1],c=grid[i+gridWidth],d=grid[i+gridWidth+1];
    return a+fx*(b-a)+fy*(c-a+fx*(d-c-b+a));
  }

  // The station model has finer spatial resolution than the satellite grid.
  // Wind displaces its small features continuously while its envelope stays
  // anchored to the observing station. A horizontal cap lets hills emerge.
  const localWidth=77,localRadius=9000,localStep=2*localRadius/(localWidth-1);
  const localMass=new Float32Array(localWidth*localWidth),localTop=new Float32Array(localMass.length);
  const localLight=new Float32Array(localMass.length);
  function bankWaves(e,n){
    return .50*Math.sin(e*.0016+n*.00065)+.32*Math.sin(n*.0022-e*.0007)+.18*Math.cos(e*.0037+n*.0012);
  }
  function updateBank(station){
    if(!station)return;
    const centerWaves=bankWaves(-station.east,-station.north);
    for(let y=0;y<localWidth;y++)for(let x=0;x<localWidth;x++){
      const e=x*localStep-localRadius,n=y*localStep-localRadius;
      const le=e-station.east,ln=n-station.north;
      const waves=bankWaves(le,ln);
      const edge=1-(e/7800)**2-(n/6800)**2+.12*waves;
      const envelope=clamp(edge/.68,0,1),i=y*localWidth+x;
      const local=station.weight*envelope*envelope*(3-2*envelope);
      localMass[i]=local*station.extinction*(.77+.20*waves);
      // Shape and lighting share the wind-advected pattern, which keeps
      // highlights attached to the bank when the map orbits.
      localLight[i]=.105*waves+.055*Math.sin(le*.0041+ln*.0010+.8*Math.cos(ln*.0017));
      // Keep the modeled top at the station aligned to its pilot constraint.
      localTop[i]=Math.max(0,(station.top+22*(waves-centerWaves))*Math.sqrt(local));
    }
  }
  function localSample(grid,i,fx,fy){
    const a=grid[i],b=grid[i+1],c=grid[i+localWidth],d=grid[i+localWidth+1];
    return a+fx*(b-a)+fy*(c-a+fx*(d-c-b+a));
  }

  let lastTime,lastIndex,station,pixels,alpha,radiance;
  const absorption=Float32Array.from({length:1025},(_,i)=>1-Math.exp(-8*i/1024));
  // Integrals of the vertical density profile and its first moment. Using
  // the entire ray interval makes opacity independent of the slice boundaries.
  const integrated=new Float32Array(129),moment=new Float32Array(129);
  for(let n=1;n<=128;n++){
    const z=(n-.5)/128,q=Math.min(1,z*6+.25,(1-z)*4.5)/128;
    integrated[n]=integrated[n-1]+q;moment[n]=moment[n-1]+q*z;
  }
  function curve(table,u){
    const x=clamp(u,0,1)*128,i=Math.min(127,Math.floor(x));
    return table[i]+(x-i)*(table[i+1]-table[i]);
  }
  function draw(pen,{camera,ratio,width,height,seconds,index,image,scale}){
    if(!camera || camera.pitch<=0 || !image || index<0)return;
    if(lastTime!==seconds || lastIndex!==index){
      updateClouds(index,seconds,image);station=stationAt(seconds);updateBank(station);
      lastTime=seconds;lastIndex=index;
    }
    const w=Math.max(1,Math.min(400,Math.ceil(width*.68))),h=Math.max(1,Math.round(height*w/width));
    if(!pixels || raster.width!==w || raster.height!==h){
      raster.width=w;raster.height=h;pixels=ink.createImageData(w,h);
      alpha=new Float32Array(w*h);radiance=new Float32Array(w*h);
    }
    alpha.fill(0);radiance.fill(0);
    const shrink=w/width;
    const cp=camera.pitch===90?0:Math.cos(camera.pitch*radians),sp=Math.sin(camera.pitch*radians);
    const sy=Math.sin(camera.yaw*radians),cy=Math.cos(camera.yaw*radians);
    const ppm=scale/metersPerDegree,vert=ppm*sp*shrink;
    const midY=camera.groundCenterY*shrink;
    const du=sy/scale*cellX,dv=-cy/scale*cellY;
    const nearView=cp?(camera.groundCenterY-height-2000*ppm*sp)/cp:-Infinity;
    const farView=cp?camera.groundCenterY/cp:Infinity;
    const terrainOn=showTerrain;
    // Upload just the occupied band in each column. Accumulate transmittance
    // front to back and stop each sample at the closest visible terrain.
    for(let x=0;x<w;x++){
      const across=(x+.5)/shrink-width/2;
      const lon0=centerX+across*cy/scale,north0=centerY-across*sy/scale;
      const u0=(lon0-west)*cellX-.5,v0=(northM-north0)*cellY-.5;
      let near=Math.max(-camera.clipDepth,nearView),far=Math.min(camera.clipDepth,farView);
      if(Math.abs(du)>1e-10){
        const a=-u0/du,b=(gridWidth-1.001-u0)/du;near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
      }else if(u0<0 || u0>=gridWidth-1)continue;
      if(Math.abs(dv)>1e-10){
        const a=-v0/dv,b=(gridHeight-1.001-v0)/dv;near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
      }else if(v0<0 || v0>=gridHeight-1)continue;
      if(far<=near)continue;
      // Keep projected cells short enough that splitting a slanted light
      // path across neighboring columns cannot leave horizontal bands.
      const maxStep=Math.min(ppm*360,8/Math.max(.0001,cp*shrink));
      const count=Math.max(1,Math.min(400,Math.ceil((far-near)/maxStep)));
      const step=(far-near)/count,halfY=.5*step*cp*shrink;
      const rayLength=step/(ppm*sp);
      for(let n=0;n<count;n++){
        const f=near+(n+.5)*step;
        const u=clamp(u0+du*f,0,gridWidth-1.001),v=clamp(v0+dv*f,0,gridHeight-1.001);
        const col=Math.floor(u),row=Math.floor(v),i=row*gridWidth+col,fx=u-col,fy=v-row;
        const floor=terrainOn?sample(terrain,i,fx,fy):0;
        const cloud=sample(cloudMass,i,fx,fy),roof=cloud>.013?sample(tops,i,fx,fy):0;
        const traceY=midY-f*cp*shrink;
        let zFog=0,densityFog=0,bankLight=0;
        if(station){
          const lx=((lon0+f*sy/scale-field.lon)*metersPerDegree+localRadius)/localStep;
          const ly=((north0+f*cy/scale-fieldNorth)*metersPerDegree+localRadius)/localStep;
          if(lx>=0 && lx<localWidth-1 && ly>=0 && ly<localWidth-1){
            const ix=Math.floor(lx),iy=Math.floor(ly),at=iy*localWidth+ix;
            zFog=localSample(localTop,at,lx-ix,ly-iy);
            densityFog=localSample(localMass,at,lx-ix,ly-iy);
            bankLight=localSample(localLight,at,lx-ix,ly-iy);
          }
        }
        // Stratus depth is modeled beneath the retrieved top. A detached
        // satellite deck need not reach the ground at the observing station.
        const cloudBase=Math.max(floor,roof-clamp(roof*.34,65,380));
        for(let layer=0;layer<2;layer++){
          const top=layer?zFog:roof,base=layer?floor:cloudBase;
          if(top<=base+.5)continue;
          const density=layer?densityFog:cloud*.003;
          if(density<.000003)continue;
          const yTop=traceY-top*vert,yBase=traceY-base*vert;
          const first=Math.max(0,Math.floor(yTop-halfY)),end=Math.min(h,Math.ceil(yBase+halfY));
          for(let y=first,p=y*w+x;y<end;y++,p+=w){
            if(alpha[p]>.972)continue;
            // A pixel spans a finite height even when the true bank is thin.
            const spread=Math.max(.5,halfY);
            const lo=Math.max(yTop,y+.5-spread),hi=Math.min(yBase,y+.5+spread);
            if(hi<=lo)continue;
            const thickness=yBase-yTop;
            const pa=(yBase-hi)/thickness,pb=(yBase-lo)/thickness;
            const integral=curve(integrated,pb)-curve(integrated,pa);
            if(integral<.000001)continue;
            const phase=(curve(moment,pb)-curve(moment,pa))/integral;
            const segment=integral*thickness/(2*spread);
            const d=cp>1e-4?f+(traceY-(y+.5)-(base+phase*(top-base))*vert)/(cp*shrink):f;
            if(terrainOn && landformOccluded((x+.5)/shrink,(y+.5)/shrink,d))continue;
            const optical=rayLength*density*segment;
            const absorb=absorption[Math.min(1024,Math.round(optical*128))];
            const weight=(1-alpha[p])*absorb;
            radiance[p]+=weight*(.36+.39*phase+(layer?.10+bankLight:.16*cloud));
            alpha[p]+=weight;
          }
        }
      }
    }
    const out=pixels.data,night=nightLights;
    for(let i=0;i<alpha.length;i++){
      const a=alpha[i],p=4*i;
      if(a<.003){out[p+3]=0;continue;}
      const light=radiance[i]/a;
      out[p]=(night?50:96)+light*(night?71:140);
      out[p+1]=(night?65:113)+light*(night?70:128);
      out[p+2]=(night?78:123)+light*(night?66:117);
      out[p+3]=Math.round(220*a);
    }
    ink.putImageData(pixels,0,0);
    pen.save();pen.setTransform(ratio,0,0,ratio,0,0);pen.imageSmoothingEnabled=true;
    pen.drawImage(raster,0,0,width,height);pen.restore();
  }
  // Read the same reconstruction as grids for the flight cameras.
  draw.flightLayer=(index,seconds,image)=>{
    if(index>=0 && image)updateClouds(index,seconds,image);else{tops.fill(0);cloudMass.fill(0);}
    return {width:gridWidth,height:gridHeight,tops,mass:cloudMass,station:stationAt(seconds)};
  };
  return draw;
}
