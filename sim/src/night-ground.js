// The VIIRS composite is cached at its own ground resolution. Restrict its
// display to the coastline so offshore radiance spill stays out of the bay.
let nightGroundImage=null;
function makeNightGroundImage(){
  const {width,height,bounds}=data.nightRadiance;
  const [west,south,east,north]=bounds;
  const top=merc(north),bottom=merc(south);
  const glow=document.createElement('canvas');
  glow.width=width;glow.height=height;
  const raster=glow.getContext('2d');
  const frame=raster.createImageData(width,height);
  const palette=new Uint8ClampedArray(256*4);
  for(let v=0;v<256;v++){
    const signal=v/255;
    palette[v*4]=140+51*signal;
    palette[v*4+1]=109+45*signal;
    palette[v*4+2]=77+38*signal;
    palette[v*4+3]=255*Math.pow(signal,1.75);
  }
  for(let i=0;i<nightPixels.length;i++){
    const j=nightPixels[i]*4;
    for(let channel=0;channel<4;channel++)frame.data[i*4+channel]=palette[j+channel];
  }
  raster.putImageData(frame,0,0);
  const land=projectLandMask(west,top,width/(east-west),height/(top-bottom),width,height);
  raster.globalCompositeOperation='destination-in';
  raster.fill(land,'evenodd');
  return glow;
}
function paintNightGround(ctx,width,height,xy,scale){
  if(!nightLights || !nightIntensity)return;
  const [west,south,east,north]=data.nightRadiance.bounds;
  const [x0,y0]=xy(west,north),[x1,y1]=xy(east,south);
  const left=Math.max(-1,x0),top=Math.max(-1,y0),right=Math.min(width+1,x1),bottom=Math.min(height+1,y1);
  if(right<=left || bottom<=top)return;
  if(!nightGroundImage)nightGroundImage=makeNightGroundImage();
  const xRatio=nightGroundImage.width/(x1-x0),yRatio=nightGroundImage.height/(y1-y0);
  // In a close-up a single sensor pixel covers several blocks. Ease the
  // broad background down while the street network and façades take over.
  const localMix=Math.min(1,1800/scale);
  ctx.save();ctx.imageSmoothingEnabled=true;
  ctx.globalAlpha*=Math.sqrt(nightIntensity)*(.21+.59*localMix);
  ctx.drawImage(nightGroundImage,(left-x0)*xRatio,(top-y0)*yRatio,(right-left)*xRatio,(bottom-top)*yRatio,
    left,top,right-left,bottom-top);
  ctx.restore();
}
