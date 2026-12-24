// Keep the altitude-colored symbols at regional scale. Once an aircraft spans
// enough pixels to show its wings and engines, draw the shared mesh in metres.
const mapAirframeSprites=new Map();
const mapAirframeKeys=new WeakMap();
let nextAirframeKey=0, spritePixels=0;

function mapAirframeSprite(frame,heading,tilt,size,rotorPhase,gearDown){
  let id=mapAirframeKeys.get(frame);
  if(id===undefined){id=nextAirframeKey++;mapAirframeKeys.set(frame,id);}
  const pitch=Math.min(90,Math.round(tilt/3)*3);
  const bearing=((Math.round(heading/3)*3)%360+360)%360;
  const key=[id,bearing,pitch,size,rotorPhase,gearDown].join('/');
  let sprite=mapAirframeSprites.get(key);
  if(sprite){
    mapAirframeSprites.delete(key);
  }else{
    const sheet=document.createElement('canvas');
    sheet.width=sheet.height=size;
    const pen=sheet.getContext('2d',{willReadFrequently:true});
    pen.translate(size/2,size/2);
    const metres=Math.max(frame.length,frame.span)*1.25;
    drawMapAirframe(pen,frame,{heading:bearing,pitch,pixelsPerMetre:size/metres,rotorPhase,gearDown});
    sprite={sheet,pen,mask:null};
    spritePixels+=size*size;
    // Bound both backing stores and any lazily-read picking masks during a long orbit.
    while(spritePixels>2400000 && mapAirframeSprites.size){
      const oldest=mapAirframeSprites.keys().next().value;
      spritePixels-=mapAirframeSprites.get(oldest).sheet.width**2;
      mapAirframeSprites.delete(oldest);
    }
  }
  mapAirframeSprites.set(key,sprite);
  return sprite;
}

function paintResolvedMapAircraft(point,frame){
  point.modelHit=null;
  if(!frame?.known || k<14000)return false;
  const ppm=k/(111319.49079327358*Math.cos(point.lat*radians));
  const extent=Math.max(frame.length,frame.span)*ppm;
  if(extent<18)return false;
  let heading=point.bearing;
  if(!Number.isFinite(heading) && point.segment.kind==='aircraft')
    heading=flightViewParkedCourse(point.segment,time);
  if(!Number.isFinite(heading))return false;
  const size=extent*1.25, tilt=cam?.pitch??0;
  const lift=point.segment.kind==='aircraft'?frame.groundHeight*ppm*Math.sin(tilt*radians):0;
  const resolution=clamp(2**Math.ceil(Math.log2(size*pixelRatio)),48,512);
  const rotorPhase=Math.floor(rotorPhaseAt(point,frame,time)*8)/8;
  const gearDown=frame.family==='rotor' && point.segment.kind==='aircraft';
  const sprite=mapAirframeSprite(frame,heading-(cam?.yaw??0),tilt,resolution,rotorPhase,gearDown);
  ctx.drawImage(sprite.sheet,-size/2,-size/2-lift,size,size);
  point.modelHit={sprite,size,lift};
  return true;
}

function mapAirframeContains(point,x,y){
  if(!point.modelHit)return false;
  const {sprite,size,lift}=point.modelHit, resolution=sprite.sheet.width;
  const sx=Math.floor(((x-point.x)/size+.5)*resolution);
  const sy=Math.floor(((y-point.y+lift)/size+.5)*resolution);
  if(sx<0 || sy<0 || sx>=resolution || sy>=resolution)return false;
  sprite.mask??=sprite.pen.getImageData(0,0,resolution,resolution).data;
  return sprite.mask[(sy*resolution+sx)*4+3]>45;
}

const lightTrafficShape=new Path2D('M0 -7 Q1.5 -6 1.2 -2.8 L7 -2 7 -.1 1.1 -.5 .6 4.2 3.5 5.4 3.4 6.3 0 5.8 -3.4 6.3 -3.5 5.4 -.6 4.2 -1.1 -.5 -7 -.1 -7 -2 -1.2 -2.8 Q-1.5 -6 0 -7Z');
const rotorTrafficShape=new Path2D(
  'M0 -5.4 Q2.4 -5.3 2.4 -2 V.4 Q2.3 2 1 2.5 L.6 6.6 2.1 7 V8 L0 7.6 -2.1 8 V7 L-.6 6.6 -1 2.5 '+
  'Q-2.4 1.9 -2.4 .4 V-2 Q-2.4 -5.3 0 -5.4Z '+
  'M-7.6 -3.3 L7.3 .6 7.1 1.7 -7.8 -2.2Z M1 -7.7 L2.2 -7.4 -1.5 5.6 -2.6 5.3Z');
// A centered rotor hub does not imply a heading for a parked or hovering target.
const rotorHubSymbol=new Path2D('M-1.2 -6 H.1 L.7 -1.1 5.8 -2 6 -.7 1.3 .3 1.6 5.7 .3 6 -.3 1.3 -5.8 2 -6 .7 -1.2 -.2 Z');
function mapAircraftSymbol(frame){
  if(frame?.family==='rotor')return rotorTrafficShape;
  if(frame?.family==='light' || frame?.family==='prop' || frame?.family==='glider')return lightTrafficShape;
  return frame && !frame.known && !frame.type?unknownSymbol:silhouette;
}
