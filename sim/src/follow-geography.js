// Regional land, roads and city labels retain precedence throughout the original map.
const geographyPaths=new WeakMap();
const detailedGeography={west:geo.bbox[0],south:geo.bbox[1],east:geo.bbox[2],north:geo.bbox[3]};
function withinDetailedGeography(lon,lat){
  const {west,east,south,north}=detailedGeography;
  return lon>=west && lon<=east && lat>=south && lat<=north;
}
function followTilePath(tile,layer){
  let paths=geographyPaths.get(tile);
  if(!paths)geographyPaths.set(tile,paths=new Map());
  if(paths.has(layer))return paths.get(layer);
  const polygon=layer==='land' || layer==='lake',path=new Path2D();
  for(const part of tile[layer]){
    path.moveTo(part[0],part[1]);
    for(let i=2;i<part.length;i+=2)path.lineTo(part[i],part[i+1]);
    if(polygon)path.closePath();
  }
  paths.set(layer,path);
  return path;
}
function paintFollowGeography(c,w,h,xy,scale){
  const dataset=data.followGeography;
  if(!dataset || scale<=0 || !Number.isFinite(scale))return;
  const latitude=y=>Math.atan(Math.sinh(y*radians))/radians;
  if(withinDetailedGeography(centerX,latitude(centerY)))return;
  const {west,east,south,north}=detailedGeography;
  const left=Math.max(-180,centerX-w/(2*scale)),right=Math.min(180,centerX+w/(2*scale));
  const bottom=Math.max(-85,latitude(centerY-h/(2*scale))),top=Math.min(85,latitude(centerY+h/(2*scale)));
  const step=dataset.tileDegrees,z=scale/dataset.coordinateScale,tiles=[],places=[];
  for(let x=Math.floor(left/step)*step;x<=right;x+=step){
    for(let y=Math.floor(bottom/step)*step;y<=top;y+=step){
      const tile=dataset.tiles[x+','+y];
      if(!tile)continue;
      tiles.push({tile,anchor:xy(x,y)});
      for(const city of tile.place || []){
        if(city[0]<left || city[0]>right || city[1]<bottom || city[1]>top || withinDetailedGeography(city[0],city[1]))continue;
        places.push(city);
      }
    }
  }
  c.save();
  // A tile near the west coast can overlap the higher-detail regional data.
  const [a,b]=xy(west,north),[d,e]=xy(east,south);
  if(a<w && d>0 && b<h && e>0){
    c.beginPath();c.rect(0,0,w,h);c.rect(a,b,d-a,e-b);c.clip('evenodd');
  }
  const colors=nightLights
    ? {land:'#171e23',lake:'#0b131b',river:'#2c3c45',boundary:'#485057',road:'#3d3932',runway:'#757b80'}
    : {land:'#292d2c',lake:'#121a1e',river:'#32434b',boundary:'#505653',road:'#414541',runway:'#777e7a'};
  for(const layer of ['land','lake','river','road','boundary','runway']){
    if(layer==='runway' && scale<450 || layer==='road' && !showRoads)continue;
    const fill=layer==='land' || layer==='lake';
    c.fillStyle=c.strokeStyle=colors[layer];c.lineWidth=(layer==='runway'?1.6:layer==='river'?.75:.65)/z;
    for(const {tile,anchor} of tiles){
      if(!tile[layer])continue;
      c.save();c.translate(anchor[0],anchor[1]);c.scale(z,-z);
      const path=followTilePath(tile,layer);
      if(fill)c.fill(path,'evenodd');else c.stroke(path);
      c.restore();
    }
  }
  c.font='500 11px system-ui,sans-serif';c.textAlign='left';c.textBaseline='middle';
  c.lineJoin='round';c.lineWidth=2.4;
  const occupied=[];
  places.sort((a,b)=>b[3]-a[3]);
  for(const [lon,lat,name] of places){
    const [x,y]=xy(lon,lat);
    const box=[x-5,y-10,x+c.measureText(name).width+9,y+10];
    if(occupied.some(r=>r[0]<box[2]&&r[2]>box[0]&&r[1]<box[3]&&r[3]>box[1]))continue;
    occupied.push(box);
    c.fillStyle='#adb2ab';c.beginPath();c.arc(x,y,1.3,0,Math.PI*2);c.fill();
    c.strokeStyle=colors.land;c.strokeText(name,x+4,y);
    c.fillText(name,x+4,y);
    if(occupied.length>=15)break;
  }
  c.restore();
}

// A close or edge-on follow camera may see only sky or ocean. Give the
// followed report an unambiguous geographic reference even in that case.
function followGeographicContext(lon,lat){
  if(!Number.isFinite(lon)||!Number.isFinite(lat)||withinDetailedGeography(lon,lat))return '';
  const dataset=data.followGeography;
  if(!dataset)return '';
  const step=dataset.tileDegrees,tx=Math.floor(lon/step)*step,ty=Math.floor(lat/step)*step;
  let best=null,distance=Infinity,bearing=0;
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
    const x=((tx+dx*step+180)%360+360)%360-180,y=ty+dy*step;
    const cities=dataset.tiles[x+','+y]?.place || [];
    for(const [clon,clat,name] of cities){
      const east=((lon-clon+540)%360-180)*Math.cos((lat+clat)*radians/2),north=lat-clat;
      const nm=60*Math.hypot(north,east);
      if(nm<distance){distance=nm;best=name;bearing=Math.atan2(east,north)/radians;}
    }
  }
  if(best && distance<2)return 'Near '+best;
  if(best && distance<85){
    const side=['N','NE','E','SE','S','SW','W','NW'][((Math.round(bearing/45)%8)+8)%8];
    return Math.round(distance)+' NM '+side+' of '+best;
  }
  return Math.abs(lat).toFixed(2)+'°'+(lat<0?'S':'N')+' · '+Math.abs(lon).toFixed(2)+'°'+(lon<0?'W':'E');
}
