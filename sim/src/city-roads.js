// Census road files are tiled in the same north-up Mercator plane as the camera.
// Decode just the road classes a view can resolve, retaining a bounded working set.
// TIGER supplies centerlines. Pavement width is an estimate by road class.
const roadWidthsM = [12,9,5,7,5.5];
const roadGrid = (() => {
  const {origin,resolution,tileSize} = cityRoads.meta;
  const step = tileSize / resolution;
  const tiles = cityRoads.tiles.map(([i,j,...groups]) => ({
    i,j,groups,x:origin[0]+(i+.5)*step,y:origin[1]+(j+.5)*step
  }));
  const cache = new Map();
  // Keep the source alignment and add grade breaks between its vertices. A
  // straight street crossing a hill may have only two points in the source.
  function drapeStreet(out,x0,y0,z0,x1,y1,z1,degreePerM) {
    const steps=Math.ceil(Math.hypot(x1-x0,y1-y0)/(35*degreePerM));
    if(steps>1){
      const height=[z0];
      for(let i=1;i<steps;i++){
        const f=i/steps,lon=x0+(x1-x0)*f,north=y0+(y1-y0)*f;
        height.push(landformElevationAtMercator(lon,north)??0);
      }
      height.push(z1);
      // Drop intermediate samples on level or constant-grade stretches. This
      // keeps their road name placement and their per-frame vertex cost.
      function gradeBreaks(a,b){
        let split=0,error=.65;
        for(let i=a+1;i<b;i++){
          const offset=Math.abs(height[i]-(height[a]+(height[b]-height[a])*(i-a)/(b-a)));
          if(offset>error){error=offset;split=i;}
        }
        if(!split)return;
        gradeBreaks(a,split);
        const f=split/steps;
        out.push(x0+(x1-x0)*f,y0+(y1-y0)*f,height[split]*degreePerM);
        gradeBreaks(split,b);
      }
      gradeBreaks(0,steps);
    }
    out.push(x1,y1,z1*degreePerM);
  }
  function geometries(tile,kind) {
    const key=tile.i+','+tile.j+','+kind;
    let paths=cache.get(key);
    if(paths){cache.delete(key);cache.set(key,paths);return paths;}
    const bytes=atob(tile.groups[kind]), widths=atob(data.sfRoadWidths?.tiles[key] || '');
    let i=0;
    function uint(){let n=0,shift=0,b;do{b=bytes.charCodeAt(i++);n|=(b&127)<<shift;shift+=7;}while(b&128);return n;}
    function delta(){const n=uint();return (n>>>1)^-(n&1);}
    paths=[];
    const degreePerM=Math.cosh(tile.y*radians)/111319.49;
    while(i<bytes.length){
      const n=uint(),name=uint(),coords=[];
      let x=tile.i*tileSize+uint(),y=tile.j*tileSize+uint();
      let x0,y0,z0,left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity;
      for(let point=0;point<n;point++){
        if(point){x+=delta();y+=delta();}
        const lon=origin[0]+x/resolution,north=origin[1]+y/resolution;
        const elev=landformElevationAtMercator(lon,north)??0;
        if(point)drapeStreet(coords,x0,y0,z0,lon,north,elev,degreePerM);
        else coords.push(lon,north,elev*degreePerM);
        x0=lon;y0=north;z0=elev;
        left=Math.min(left,lon);right=Math.max(right,lon);
        bottom=Math.min(bottom,north);top=Math.max(top,north);
      }
      const widthM=widths.charCodeAt(paths.length)/2 || roadWidthsM[kind];
      paths.push({name,widthM,x:(left+right)/2,y:(top+bottom)/2,r:Math.hypot(right-left,top-bottom)/2,
        ...bridgeRoadSegments(Float64Array.from(coords))});
    }
    cache.set(key,paths);
    if(cache.size>1000)cache.delete(cache.keys().next().value);
    return paths;
  }
  return {step,tiles,geometries};
})();

function paintCityRoads(context,camera,width,height,scale,terrainEnabled){
  const pitch=(camera?.pitch||0)*radians,yaw=(camera?.yaw||0)*radians;
  const sp=Math.sin(pitch),cp=Math.max(0,Math.cos(pitch)),sy=Math.sin(yaw),cy=Math.cos(yaw);
  const midY=camera?.groundCenterY??height/2;
  const clip=camera?.clipDepth??Infinity;
  const terrain=Boolean(camera&&terrainEnabled),heightPx=terrain?landformGrid.maximum*.0000128*scale*sp:0;
  const level=scale*Math.sqrt(Math.max(.07,cp));
  const maxKind=level<530?0:level<1650?1:level<2350?2:level<5100?3:4;
  const pxPerM=scale*Math.cosh(centerY*radians)/111319.491;
  const pad=roadGrid.step*.5+.0051,extent=scale*pad*(Math.abs(sy)+Math.abs(cy));
  const visible=[];
  for(const tile of roadGrid.tiles){
    const dx=(tile.x-centerX)*scale,dy=(tile.y-centerY)*scale;
    const x=width/2+cy*dx-sy*dy,forward=sy*dx+cy*dy,y=midY-cp*forward;
    if(x < -extent-12 || x>width+extent+12 || Math.abs(forward)>clip+extent)continue;
    if(y+extent*cp < -12 || y-extent*cp-heightPx>height+12)continue;
    visible.push(tile);
  }
  const shade=['#85918e','#677574','#5b6869','#49575a','#434f52'];
  const nightBase=[[47,51,54],[40,45,48],[38,43,46],[35,39,43],[29,34,39]];
  const nightWarm=[[165,140,99],[135,111,79],[111,96,73],[90,78,66],[67,65,60]];
  const nightStrength=nightLights?Math.sqrt(nightIntensity):0;
  const min=[1.05,.78,.60,.54,.48];
  const labelCandidates=[];
  const steep=terrain && (camera?.pitch||0)>=30;
  const margin=12;
  context.save();context.lineJoin='round';context.lineCap='round';
  for(let kind=maxKind;kind>=0;kind--){
    const path=new Path2D(), pavement=new Path2D(), lampPoints=new Path2D();
    const lightBands=nightLights?Array.from({length:6},()=>new Path2D()):null;
    const nightPavement=nightLights?lightBands.map(()=>new Path2D()):null;
    for(const tile of visible){
      if(!tile.groups[kind])continue;
      const interval=nightLights && kind<2?(kind===0?82:114)*Math.cosh(tile.y*radians)/111319.491:0;
      for(const road of roadGrid.geometries(tile,kind)){
        const {coords,name}=road;
        if(nightLights && road.lightBand===undefined){
          const j=3*Math.floor(coords.length/6);
          const lat=Math.atan(Math.sinh(coords[j+1]*radians))/radians;
          road.lightBand=Math.round(5*nightRadiance(coords[j],lat));
        }
        const stroke=nightLights?lightBands[road.lightBand]:path;
        const surface=nightLights?nightPavement[road.lightBand]:pavement;
        const halfWidth=.5*road.widthM*pxPerM;
        const lamps=nightLights && nightStrength>0 && kind<2 && road.lightBand>=2 && level>5300;
        // The phase is tied to the road's world position, keeping the
        // illustrative lights fixed while the map is tilted or scrubbed.
        let distance=0;
        const phase=lamps?interval*((Math.round(Math.abs(coords[0]*29453+coords[1]*4219))%251)/251):0;
        let previousX=0,previousY=0,wasVisible=false,previousInside=false,label=null;
        for(let j=0;j<coords.length;j+=3){
          const east=(coords[j]-centerX)*scale,north=(coords[j+1]-centerY)*scale;
          const forward=sy*east+cy*north,x=width/2+cy*east-sy*north;
          const y=midY-cp*forward-(terrain?sp*coords[j+2]*scale:0);
          const inside=x>=-margin && x<=width+margin && y>=-margin && y<=height+margin;
          let valid=Math.abs(forward)<=clip;
          if(valid && inside && steep && landformOccluded(x,y,forward))valid=false;
          const segmentLength=lamps && j>0?Math.hypot(coords[j]-coords[j-3],coords[j+1]-coords[j-2]):0;
          if(valid && wasVisible && !(showBridges && scale>=1500 && road.deckMask?.[j/3])){
            // Check segment bounds as well as vertices so a long, straight road
            // crossing a close-up with both endpoints offscreen is preserved.
            if(inside || previousInside || (Math.min(x,previousX)<=width+margin && Math.max(x,previousX)>=-margin && Math.min(y,previousY)<=height+margin && Math.max(y,previousY)>=-margin)){
              stroke.moveTo(previousX,previousY);stroke.lineTo(x,y);
              if(halfWidth>.55){
                // Project the cross-street vector with the ground. A street
                // running across a steeply tilted view foreshortens in width.
                const dx=coords[j]-coords[j-3],dy=coords[j+1]-coords[j-2];
                const f=halfWidth/(Math.hypot(dx,dy)||1);
                const wx=(cy*dy+sy*dx)*f,wy=cp*(cy*dx-sy*dy)*f;
                surface.moveTo(previousX+wx,previousY+wy);surface.lineTo(x+wx,y+wy);
                surface.lineTo(x-wx,y-wy);surface.lineTo(previousX-wx,previousY-wy);
                surface.closePath();
              }
              if(lamps && segmentLength>0){
                const first=Math.ceil((distance-phase)/interval)*interval+phase;
                const radius=Math.min(1.1,.5+pxPerM*.6);
                for(let d=first;d<distance+segmentLength;d+=interval){
                  const t=(d-distance)/segmentLength;
                  lampPoints.rect(previousX+(x-previousX)*t-radius,previousY+(y-previousY)*t-radius,radius*2,radius*2);
                }
              }
              if(name && cp>.26 && (kind<2 || level>10500)){
                const length=Math.hypot(x-previousX,y-previousY);
                const lx=(x+previousX)/2,ly=(y+previousY)/2;
                if(length>(label?.length||28) && lx>50 && lx<width-50 && ly>48 && ly<height-42){
                  label={name,x:lx,y:ly,angle:Math.atan2(y-previousY,x-previousX),length,kind};
                }
              }
            }
          }
          distance+=segmentLength;
          previousX=x;previousY=y;wasVisible=valid;previousInside=inside;
        }
        if(label)labelCandidates.push(label);
      }
    }
    if(nightLights){
      for(let band=0;band<lightBands.length;band++){
        const amount=nightStrength*band/(lightBands.length-1);
        const color=nightBase[kind].map((value,i)=>Math.round(value+(nightWarm[kind][i]-value)*amount));
        context.fillStyle=context.strokeStyle='rgb('+color.join(',')+')';
        context.fill(nightPavement[band]);context.lineWidth=min[kind];context.stroke(lightBands[band]);
      }
      context.fillStyle='rgba(212,175,114,'+(.80*nightStrength)+')';context.fill(lampPoints);
    }else{
      context.fillStyle=context.strokeStyle=shade[kind];
      context.fill(pavement);context.lineWidth=min[kind];context.stroke(path);
    }
  }
  context.restore();
  function paintNames(){
    context.save();context.lineJoin='round';
    // Place a few actual road names along their segments. Reserve HUD corners
    // and leave intersections clear for aircraft and surface labels.
    const limit=width<520?3:7,placed=[],named=new Set();
    context.font='500 10px Geist,system-ui,sans-serif';context.textAlign='center';context.textBaseline='bottom';
    labelCandidates.sort((a,b)=>a.kind-b.kind || b.length-a.length);
    for(const label of labelCandidates){
      if(placed.length>=limit)break;
      if(named.has(label.name))continue;
      const text=cityRoads.names[label.name].replace(/\bBrg\b/g,'Bridge');
      const w=context.measureText(text).width;
      if(label.length<w*.82 || (label.x<210 && label.y<99) || (label.x>width-90 && label.y<175))continue;
      if(placed.some(p=>Math.abs(p.x-label.x)<(p.w+w)/2+45 && Math.abs(p.y-label.y)<48))continue;
      const angle=label.angle>Math.PI/2?label.angle-Math.PI:label.angle < -Math.PI/2?label.angle+Math.PI:label.angle;
      context.save();context.translate(label.x,label.y);context.rotate(angle);context.lineWidth=2.6;
      context.strokeStyle='#282c2f';context.strokeText(text,0,-2);context.fillStyle=label.kind<2?'#b9bdbd':'#a3a6a6';
      context.fillText(text,0,-2);context.restore();placed.push({x:label.x,y:label.y,w});named.add(label.name);
    }
    context.restore();
  }
  if(camera && is3D)paintNames();
  else return paintNames;
}
