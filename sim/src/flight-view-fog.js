// Contrast is modeled between station reports. Preserve the actual report for
// the HUD, including the upper bound when the station transmits M1/4SM.
const flightFogSamples=fogActive?fogRecording.weather.reports.filter(r=>Number.isFinite(r.visibilityMi)).map(report=>({
  report,
  logRange:Math.log(Math.max(.0625,report.visibilityMi)*1609.344),
  present:/\b(?:FZFG|BCFG|MIFG|PRFG|FG|BR)\b/.test(report.raw.split(' RMK')[0])?1:0
})):[];

function flightFogAt(camera,seconds){
  if(!fogActive)return null;
  const field=airports.get('SFO');
  const range=60*Math.hypot((camera.lon-field.lon)*Math.cos(field.lat*radians),camera.lat-field.lat);
  if(range>=5)return null;
  const index=flightFogSamples.findLastIndex(sample=>sample.report.sec<=seconds);
  if(index<0)return null;
  const from=flightFogSamples[index],to=flightFogSamples[index+1]??from;
  if(!from.present && !to.present)return null;
  const t=to===from?0:(seconds-from.report.sec)/(to.report.sec-from.report.sec);
  const blend=t*t*(3-2*t);
  const presence=from.present+blend*(to.present-from.present);
  const terrainFt=(landformElevation(camera.lon,camera.lat)??0)/.3048;
  const height=Math.max(0,camera.alt-terrainFt);
  const fade=presence*clamp((5-range)/3,0,1)*clamp((650-height)/500,0,1);
  if(fade<=0)return null;
  // The same proportional change in visual range has the same weight whether
  // it happens in dense fog or in mist. Clearing also restores sky contrast.
  const logRange=from.logRange+blend*(to.logRange-from.logRange);
  const visibility=Math.exp(logRange);
  const rgb=nightLights?[88,100,106]:[175,186,187];
  // Subpixel changes in contrast can reuse a parked camera's scenery frame.
  const shadeKey=Math.round(logRange*256)+'/'+Math.round(fade*255);
  return {report:from.report,visibility,fade,rgb,shadeKey};
}

function flightFogOpacity(fog,distance){
  // A target retains five per cent of its original contrast at the visibility range.
  return fog.fade*(1-Math.exp(-2.996*Math.max(0,distance)/fog.visibility));
}

// In clear air, distant buildings and bridges fade toward the horizon color.
function flightClearAir(camera){
  const rgb=flightAtmosphere.haze(sceneLight,camera.heading,camera.alt*.3048,nightLights);
  return {rgb,fade:1,visibility:nightLights?170000:145000,colors:new Map()};
}

// The flight cameras share the map's reconstruction of the recorded fog.
let flightDeckModel=null,flightDeckLayer=null;
function flightFogDeck(seconds){
  if(!fogActive)return null;
  const at=Math.floor(seconds/20)*20;
  if(flightDeckLayer?.at===at)return flightDeckLayer;
  const source=fogRecording.weather;
  flightDeckModel??=createFogVolume(source.bbox,source,fogRecording.heights);
  const index=cloudFrameAt(at),layer=flightDeckModel.flightLayer(index,at,cloudImages[index]);
  const field=airports.get('SFO');
  let ceiling=layer.station?layer.station.top+45:0;
  for(let i=0;i<layer.tops.length;i++)if(layer.mass[i]>.12)ceiling=Math.max(ceiling,Math.min(1000,layer.tops[i])+70);
  return flightDeckLayer={...layer,at,key:at,ceiling,bounds:source.bbox,lon:field.lon,lat:field.lat};
}

let flightFogSheet=null;
// Terrain is already depth-tested in WASM or JS. Surface markings sit on the
// airport plane, so its nearer intersection also bounds the optical path.
function paintFlightSurfaceFog(ctx,camera,width,height,fog){
  const terrain=flightViewLandscape;
  const w=terrain.width,h=terrain.height;
  if(camera.renderBuffers)flightFogSheet=camera.renderBuffers.fogSheet;
  if(!flightFogSheet || flightFogSheet.canvas.width!==w || flightFogSheet.canvas.height!==h){
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const context=canvas.getContext('2d'),image=context.createImageData(w,h);
    flightFogSheet={canvas,context,image,pixels:new Uint32Array(image.data.buffer),lookup:new Uint8Array(513)};
    if(camera.renderBuffers)camera.renderBuffers.fogSheet=flightFogSheet;
  }
  const {canvas,context,image,pixels,lookup}=flightFogSheet;
  const [r,g,b]=fog.rgb,color=r|(g<<8)|(b<<16),span=fog.visibility*2,invStep=512/span;
  for(let i=0;i<513;i++)lookup[i]=Math.round(255*flightFogOpacity(fog,i*span/512));
  const elevationFt=Math.max(0,airfieldElevation('SFO'));
  const eye=Math.max(.5,(camera.alt-elevationFt)*.3048),angle=camera.pitch*radians;
  const sin=Math.sin(angle),cos=Math.cos(angle),focal=camera.focal*h/height;
  for(let y=0,i=0;y<h;y++){
    const down=(y+.5-h/2)/focal*cos-sin;
    const floor=down>0?eye/down:Infinity;
    for(let x=0;x<w;x++,i++){
      const depth=Math.min(terrain.depth[i],floor);
      pixels[i]=color|(lookup[Math.min(512,Math.round(depth*invStep))]<<24);
    }
  }
  context.putImageData(image,0,0);
  ctx.drawImage(canvas,0,0,width,height);
}

// Scenery commands use hex and RGB(A) colors. Retain their original alpha
// when mixing opaque foreground walls and partly transparent glazing with fog.
const fogColorChannels=new Map();
function flightFogColor(paint,fog,opacity){
  if(!fog.colors)return mixFlightFogColor(paint,fog,opacity);
  // Thousands of faces share a few colors and nearly equal distances.
  const step=Math.round(opacity*48),key=paint+step;
  let color=fog.colors.get(key);
  if(!color)fog.colors.set(key,color=step?mixFlightFogColor(paint,fog,step/48):paint);
  return color;
}
function mixFlightFogColor(paint,fog,opacity){
  let channels=fogColorChannels.get(paint);
  if(!channels){
    if(paint.startsWith('#')){
      let hex=paint.slice(1);
      if(hex.length<=4)hex=[...hex].map(d=>d+d).join('');
      channels=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16));
      channels.push(hex.length===8?parseInt(hex.slice(6),16)/255:1);
    }else{
      channels=paint.match(/[\d.]+/g)?.map(Number);
      if(!channels || channels.length<3)return paint;
      if(channels.length===3)channels.push(1);
    }
    if(fogColorChannels.size>2048)fogColorChannels.clear();
    fogColorChannels.set(paint,channels);
  }
  const r=Math.round(channels[0]+(fog.rgb[0]-channels[0])*opacity);
  const g=Math.round(channels[1]+(fog.rgb[1]-channels[1])*opacity);
  const b=Math.round(channels[2]+(fog.rgb[2]-channels[2])*opacity);
  return 'rgba('+r+','+g+','+b+','+channels[3]+')';
}
