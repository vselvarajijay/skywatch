// Keep shoreline paths in local Mercator units. The camera supplies the scale
// and translation, so a turn does not rebuild thousands of coastline segments.
const landPaths=(()=>{
  // County polygons share their inland edges. Only the exposed edges should
  // receive the coastline treatment; their direction varies by polygon.
  const edgeKey=(a,b)=>a[0]<b[0] || (a[0]===b[0] && a[1]<b[1]) ? a+'|'+b : b+'|'+a;
  const counts=new Map();
  for(const rings of geo.land)for(const ring of rings)for(let i=1;i<ring.length;i++){
    const key=edgeKey(ring[i-1],ring[i]);
    counts.set(key,(counts.get(key)||0)+1);
  }
  return geo.land.map(rings=>{
    const [lon,lat]=rings[0][0], north=merc(lat), path=new Path2D(),coast=new Path2D();
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const ring of rings){
      let drawingCoast=false;
      for(let i=0;i<ring.length;i++){
        const x=ring[i][0]-lon,y=north-merc(ring[i][1]);
        if(i===0)path.moveTo(x,y);else path.lineTo(x,y);
        if(i>0 && counts.get(edgeKey(ring[i-1],ring[i]))===1){
          if(!drawingCoast)coast.moveTo(ring[i-1][0]-lon,north-merc(ring[i-1][1]));
          coast.lineTo(x,y);drawingCoast=true;
        }else drawingCoast=false;
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
      path.closePath();
    }
    return {lon,lat,north,path,coast,left,right,top,bottom};
  });
})();

// Project the cached geographic paths into the same Mercator grid used by
// flight terrain, the local shoreline cutout, and the night-light mask.
function projectLandMask(west,north,kx,ky,width,height) {
  const mask = new Path2D();
  for (const land of landPaths) {
    const x = (land.lon-west)*kx, y = (north-land.north)*ky;
    if (x+land.right*kx<0 || x+land.left*kx>width || y+land.bottom*ky<0 || y+land.top*ky>height) continue;
    mask.addPath(land.path, new DOMMatrix([kx,0,0,ky,x,y]));
  }
  return mask;
}

function paintBase(ctx, W, H, xy, k, airport, frame, view, palette, {hud=true,oblique=false,selectedMarker=true}={}) {
  const selectedId = typeof airport === 'string' ? airport : airport?.id;
  const primary = ['SFO','OAK','SJC','STS','APC','CCR','HAF','PAO','SQL','NUQ','LVK','HWD','DVO','RHV','VCB','SUU'];
  const metros = iadActive?['Washington','Dulles','Reston','Leesburg','Herndon','Chantilly','Sterling','Ashburn','Manassas','Frederick','Arlington','Baltimore']:
    ['San Francisco','Oakland','San Jose','Santa Rosa','Napa','Sacramento','San Rafael','Concord','Livermore','Palo Alto'];
  const rank = (name, list) => list.includes(name) ? list.indexOf(name) : list.length;
  const byPriority = [selectedId,...primary];
  const fields = [...geo.airports].sort((a,b) => rank(a.id,byPriority)-rank(b.id,byPriority));
  const used = [[0,0,W<540?152:210,W<540?68:80],[W-66,0,W,155],[0,H-38,135,H]];
  const inFrame = (x,y,margin=0) => x>=margin && x<=W-margin && y>=margin && y<=H-margin;
  const intersects = (a,b) => a[0]<b[2] && a[2]>b[0] && a[1]<b[3] && a[3]>b[1];

  function raster(img, west, south, east, north) {
    if (!img) return;
    const [x0,y0]=xy(west,north), [x1,y1]=xy(east,south);
    const l=Math.max(-4,x0), r=Math.min(W+4,x1), t=Math.max(-4,y0), b=Math.min(H+4,y1);
    if (r<=l || b<=t) return;
    const sx=img.width/(x1-x0), sy=img.height/(y1-y0);
    ctx.drawImage(img,(l-x0)*sx,(t-y0)*sy,(r-l)*sx,(b-t)*sy,l,t,r-l,b-t);
  }
  function textAt(text,x,y,offsets,font,color,halo,paint=true) {
    ctx.font=font;
    const width=ctx.measureText(text).width;
    for (const [dx,dy,align] of offsets) {
      const left=x+dx-(align==='right'?width:align==='center'?width/2:0);
      const middle=y+dy;
      const rect=[left-4,middle-8,left+width+4,middle+8];
      if (!inFrame(rect[0],rect[1],3) || !inFrame(rect[2],rect[3],3) || used.some(r=>intersects(r,rect))) continue;
      used.push(rect);
      if(paint){
        ctx.lineWidth=2.8;ctx.strokeStyle=halo;ctx.strokeText(text,left,middle);
        ctx.fillStyle=color;ctx.fillText(text,left,middle);
      }
      return rect;
    }
    return false;
  }

  ctx.save();
  ctx.lineCap='round';ctx.lineJoin='round';ctx.textAlign='left';ctx.textBaseline='middle';
  // Keep surface and relief luminance below flight trails and observed vehicle marks.
  const sea=ctx.createLinearGradient(0,H,Math.max(1,W),0);
  sea.addColorStop(0,nightLights?'#090f15':'#0c171d');
  sea.addColorStop(1,nightLights?'#11212a':'#183039');
  ctx.fillStyle=sea;ctx.fillRect(0,0,W,H);
  paintFollowGeography(ctx,W,H,xy,k);
  ctx.fillStyle=nightLights?'#191d21':'#282e30';
  for(const land of landPaths){
    const [x,y]=xy(land.lon,land.lat);
    if(x+k*land.left>W+1 || x+k*land.right< -1 || y+k*land.top>H+1 || y+k*land.bottom< -1)continue;
    ctx.save();ctx.translate(x,y);ctx.scale(k,k);
    // A narrow water-side band keeps the coastline legible under cloud cover.
    ctx.strokeStyle=nightLights?'#1e3037':'#253e44';ctx.lineWidth=3.5/k;ctx.stroke(land.coast);
    ctx.fill(land.path,'evenodd');
    ctx.strokeStyle=nightLights?'#293337':'#3a4344';ctx.lineWidth=.55/k;ctx.stroke(land.path);
    ctx.strokeStyle=nightLights?'#3a474d':'#4b595a';ctx.lineWidth=.65/k;ctx.stroke(land.coast);ctx.restore();
  }
  ctx.globalCompositeOperation='soft-light';ctx.globalAlpha=.66/Math.max(1,k/3000);
  if(showTerrain)raster(terrain,...geo.bbox);
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  if(!oblique && showTerrain && !nightLights)paintCityHillshade(ctx,W,H,xy,k);

  if(nightLights)paintNightGround(ctx,W,H,xy,k);
  if (frame) {
    ctx.save();
    ctx.globalAlpha=(nightLights?.055:oblique?.16:.30)/Math.max(1,k/3200);
    raster(frame,-123.65,36.85,-121.15,38.95);
    ctx.restore();
  }

  // Degree graticule: one fine hairline every ~175 screen pixels.
  const latOf = y => Math.atan(Math.sinh(y*Math.PI/180))*180/Math.PI;
  const [cx,cy]=xy(centerX,latOf(centerY));
  const north=latOf(centerY+cy/k),south=latOf(centerY+(cy-H)/k);
  const west=centerX-cx/k,east=centerX+(W-cx)/k;
  const interval=[.002,.005,.01,.025,.05,.1,.25,.5,1,2,5].find(step=>step*k>=145) || 5;
  ctx.strokeStyle='rgba(183,185,186,.055)';ctx.lineWidth=.65;
  ctx.beginPath();
  for(let lon=Math.ceil(west/interval)*interval;lon<east;lon+=interval) {
    const [x]=xy(lon,north);ctx.moveTo(x,0);ctx.lineTo(x,H);
  }
  for(let lat=Math.ceil(south/interval)*interval;lat<north;lat+=interval) {
    const [,y]=xy(west,lat);ctx.moveTo(0,y);ctx.lineTo(W,y);
  }
  ctx.stroke();

  const markFields=[];
  for(const field of fields) {
    if(!selectedMarker && field.id===selectedId)continue;
    const [x,y]=xy(field.lon,field.lat);
    if(!inFrame(x,y,-8))continue;
    const box=layouts.airports[field.id]?.bbox;
    if(box && k>1200) {
      const [x0,y0]=xy(box[0],box[1]),[x1,y1]=xy(box[2],box[3]);
      if (Math.hypot(x1-x0,y1-y0)>72) continue;
    }
    markFields.push({field,x,y});
    registerOrbitFieldMark(field,[x-4,y-4,x+4,y+4],x,y);
    const major=primary.slice(0,3).includes(field.id), selected=field.id===selectedId;
    ctx.beginPath();ctx.strokeStyle=selected?palette.selected:major?'#d5dfdd':'#879998';
    ctx.fillStyle='#152020';ctx.lineWidth=selected||major?1.5:.85;
    if(field.kind==='Seaplane base') {
      ctx.moveTo(x,y-2.8);ctx.lineTo(x+2.8,y);ctx.lineTo(x,y+2.8);ctx.lineTo(x-2.8,y);ctx.closePath();
    }else{ctx.arc(x,y,selected?4:major?3.2:2,0,Math.PI*2);}
    ctx.fill();ctx.stroke();
    if (selected) {ctx.beginPath();ctx.fillStyle=palette.selected;ctx.arc(x,y,1.25,0,Math.PI*2);ctx.fill();}
  }
  const airportOffsets=[[7,-4,'left'],[-7,-4,'right'],[7,8,'left']];
  const drawAirport=({field,x,y})=>{
    const rect=textAt(field.id,x,y,airportOffsets,'600 11px ui-monospace,monospace',
      field.id===selectedId?palette.selected:'#dae3e1','#131b1d',!oblique);
    if(rect)registerOrbitFieldMark(field,rect,x,y);
    return Boolean(rect);
  };
  let airportLabels=0;
  const airportBudget = W<540 ? (view==='region'?5:7) : (view==='region'?8:13);
  for(const m of markFields.filter(m=>m.field.id===selectedId || primary.slice(0,3).includes(m.field.id))) {
    if(drawAirport(m))airportLabels++;
  }
  const names=[...geo.cities].sort((a,b)=>rank(a.name,metros)-rank(b.name,metros));
  const cityBudget = W<540?3:view==='region'?5:7;
  let cityCount=0;
  for(const city of names){
    if(cityCount>=cityBudget)break;
    const [x,y]=xy(city.lon,city.lat);
    if(!inFrame(x,y,12))continue;
    if(!metros.includes(city.name) && view!=='airport')continue;
    if(textAt(city.name,x,y,[[0,-7,'center'],[5,-12,'left'],[-5,-12,'right']],
      '500 12px Geist,system-ui,sans-serif','#aebcbb','#1c2628')) cityCount++;
  }
  for(const m of markFields) {
    if(airportLabels>=airportBudget)break;
    if(m.field.id===selectedId || primary.slice(0,3).includes(m.field.id))continue;
    if(!primary.includes(m.field.id) && view!=='airport')continue;
    if(drawAirport(m)) airportLabels++;
  }

  if(view==='region' && !iadActive) {
    const [l,t]=xy(-124.2,39.5), [r,b]=xy(-120.5,36.3);
    ctx.fillStyle=nightLights?'#0c151b':'#102027';
    if(l>0)ctx.fillRect(0,0,l,H);if(r<W)ctx.fillRect(r,0,W-r,H);
    if(t>0)ctx.fillRect(0,0,W,t);if(b<H)ctx.fillRect(0,b,W,H-b);
    const [x0,y0]=xy(-123.65,38.95),[x1,y1]=xy(-121.15,36.85);
    ctx.save();ctx.strokeStyle='#727477';ctx.globalAlpha=.55;ctx.lineWidth=.7;
    ctx.setLineDash([3,6]);ctx.strokeRect(x0,y0,x1-x0,y1-y0);ctx.restore();
  }
  ctx.restore();
  if(hud) paintGroundGuide(ctx,W,H,k,latOf(centerY));
}

function paintObliqueAirportCodes(c,camera,width,height,scale) {
  c.save();c.font='600 10px Geist,system-ui,sans-serif';
  c.textAlign='center';c.textBaseline='middle';c.lineJoin='round';c.lineWidth=3;
  const occupied=[];
  for(const {field,offsets:[left,top,right,bottom]} of orbitBaseMarks){
    if(right-left<=8)continue; // The circular airport marker has no text.
    const lon=field.lon+(left+right)/(2*scale);
    const lat=Math.atan(Math.sinh((merc(field.lat)-(top+bottom)/(2*scale))*radians))/radians;
    if(!camera.withinDepth(lon,lat))continue;
    const [x,y]=camera.project(lon,lat,0),half=c.measureText(field.id).width/2+2;
    const bounds=[x-half,y-6,x+half,y+6];
    if(bounds[0]<3 || bounds[1]<4 || bounds[2]>width-3 || bounds[3]>height-4)continue;
    if(occupied.some(([l,t,r,b])=>bounds[0]<r && bounds[2]>l && bounds[1]<b && bounds[3]>t))continue;
    occupied.push(bounds);
    c.strokeStyle='#182226';c.strokeText(field.id,x,y);
    c.fillStyle=field.id===airport.id?palette.selected:'#d0dcda';c.fillText(field.id,x,y);
    registerOrbitLabel(bounds,field.lon,field.lat,0,'airport',field.id);
  }
  c.restore();
}

const waterLabels=[
  ['Pacific Ocean',[[-123.12,37.62],[-122.79,37.62]],0],
  ['San Francisco Bay',[[-122.249,37.67],[-122.351,37.635],[-122.253,37.729],[-122.105,37.49]],310],
  ['San Pablo Bay',[[-122.406,38.062]],310],
  // Interior label positions are points on the 2025 TIGER water polygons.
  ['Lake Merritt',[[-122.256126,37.804631]],10500],
  ['Lake Merced',[[-122.492771,37.719273]],15000],
  ['San Andreas Lake',[[-122.426286,37.597069]],14000]
];

// Choose one visible anchor per body of water. Typeset in screen space to
// keep the place name upright when the viewer pitches or rotates the map.
function paintWaterLabels(c,camera,width,height,scale,project=flatXY) {
  if(camera?.pitch>72)return;
  c.save();c.textAlign='center';c.textBaseline='middle';
  c.font='500 10px Geist,system-ui,sans-serif';c.letterSpacing='2px';
  c.fillStyle=nightLights?'#547077':'#64828a';
  for(const [name,anchors,minScale] of waterLabels){
    if(scale<minScale)continue;
    const text=name.toUpperCase(),half=c.measureText(text).width/2;
    for(const [lon,lat] of anchors){
      const feet=camera && showTerrain ? Math.max(0,landformElevation(lon,lat) || 0)/.3048 : 0;
      const [x,y]=camera?camera.project(lon,lat,feet):project(lon,lat);
      if(x<half+15 || x>width-half-15 || y<53 || y>height-41)continue;
      // Near the region boundary projected anchors can fall over a mountain.
      if(camera){
        const yaw=camera.yaw*radians;
        const forward=scale*((lon-centerX)*Math.sin(yaw)+(merc(lat)-centerY)*Math.cos(yaw));
        if(landformOccluded(x,y,forward))continue;
      }
      c.fillText(text,x,y);
      break;
    }
  }
  c.restore();
}

function terrainContoursVisible(camera,scale) {
  return showTerrain && !nightLights && scale>6000 && camera?.pitch>16;
}

function paintGroundGuide(ctx,W,H,k,latitude) {
  ctx.save();ctx.textBaseline='middle';ctx.lineCap='round';ctx.lineJoin='round';
  const pxPerM=k/(111320*Math.cos(latitude*Math.PI/180));
  const lengths=k>=2600?[5,10,20,50,100,200,500,1000,2000]:[1852,3704,9260,18520,37040,92600];
  const m=lengths.filter(v=>v*pxPerM<=Math.min(90,W*.17)).pop() || lengths[0];
  const len=m*pxPerM, scale=k<2600?(m/1852)+' NM':m>=1000?(m/1000)+' km':m+' m';
  const caption=cityViews.get(view)?.summit && terrainContoursVisible(cam,k) ? scale+'   ·   20 m contours' : scale;
  const left=22,y=H-18;
  ctx.font='500 10px Geist,system-ui,sans-serif';ctx.textAlign='left';
  ctx.fillStyle='rgba(12,19,22,.82)';ctx.beginPath();
  ctx.roundRect(left-9,y-17,Math.max(len,ctx.measureText(caption).width)+18,25,6);ctx.fill();
  ctx.fillStyle='#d0dcda';ctx.fillText(caption,left,y-9);
  ctx.strokeStyle='#9cadaa';ctx.lineWidth=1;ctx.beginPath();
  ctx.moveTo(left,y-3);ctx.lineTo(left,y);ctx.lineTo(left+len,y);ctx.lineTo(left+len,y-3);ctx.stroke();
  ctx.restore();
}
