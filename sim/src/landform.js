// Height samples are integer metres on the map's original Web Mercator grid.
function decodeLandform(source, shade) {
  const {width, height, west, east, northMerc, southMerc} = source;
  const bytes = atob(source.elevations);
  delete source.elevations;
  const packed=source.encoding==='int8-row-delta-with-int16le-escape';
  let pos=0;
  const heights = new Int16Array(width*height);
  let maximum=0;
  for (let y=0; y<height; y++) {
    let z = 0;
    for (let x=0; x<width; x++) {
      const index = y*width+x;
      let delta;
      if (packed) {
        const byte=bytes.charCodeAt(pos++);
        delta=byte<128 ? byte : byte-256;
        if (byte===128) {delta=(bytes.charCodeAt(pos) | bytes.charCodeAt(pos+1)<<8)<<16>>16;pos+=2;}
      } else {delta=(bytes.charCodeAt(pos) | bytes.charCodeAt(pos+1)<<8)<<16>>16;pos+=2;}
      z+=delta;
      heights[index] = z;
      if (z>maximum) maximum=z;
    }
  }
  const colsPerDegree = (width-1)/(east-west), rowsPerDegree = (height-1)/(northMerc-southMerc);
  const degreePerMeter = new Float64Array(height);
  for (let row=0; row<height; row++)
    degreePerMeter[row] = Math.cosh((northMerc-row/rowsPerDegree)*radians)/111319.49079327358;
  const grid = {width,height,west,east,northMerc,southMerc,heights,maximum,degreePerMeter,colsPerDegree,rowsPerDegree};
  // The city grid has ten million cells. Calculate its slopes at visible
  // samples instead of allocating three additional full-size lighting grids.
  if (!shade) return grid;
  // Estimate one shared normal per vertex. Interpolating its light response
  // across cells prevents individual DEM pixels from reading as flat plates.
  const normalE = new Int8Array(heights.length), normalN = new Int8Array(heights.length), rough = new Uint8Array(heights.length);
  for (let row=0; row<height; row++) {
    const top=Math.max(0,row-1)*width, bottom=Math.min(height-1,row+1)*width;
    const xm=colsPerDegree*degreePerMeter[row], ym=rowsPerDegree*degreePerMeter[row];
    const southFactor=ym/(row>0 && row<height-1 ? 2 : 1);
    for (let col=0; col<width; col++) {
      const i=row*width+col, left=Math.max(0,col-1), right=Math.min(width-1,col+1);
      const gx=(heights[row*width+right]-heights[row*width+left])*xm/(right-left);
      const gy=(heights[bottom+col]-heights[top+col])*southFactor;
      const magnitude=Math.hypot(1,gx,gy);
      normalE[i]=Math.round(-127*gx/magnitude);
      normalN[i]=Math.round(127*gy/magnitude);
      rough[i]=Math.round(255*Math.min(1,.26+(Math.abs(gx)+Math.abs(gy))*3));
    }
  }
  return Object.assign(grid,{normalE,normalN,rough});
}
const landformGrid = decodeLandform(relief,true);
const cityElevationGrid = decodeLandform(reliefDetail,false);

// Local structures and both camera renderers share the same metre samples.
function landformElevationAtMercator(lon,north) {
  const fine=cityElevationGrid;
  const g=lon>=fine.west && lon<fine.east && north<=fine.northMerc && north>fine.southMerc ? fine : landformGrid;
  const u=(lon-g.west)*g.colsPerDegree, v=(g.northMerc-north)*g.rowsPerDegree;
  if (u<0 || v<0 || u>=g.width-1 || v>=g.height-1) return null;
  const x=Math.floor(u), y=Math.floor(v), i=y*g.width+x;
  const a=g.heights[i], b=g.heights[i+1], c=g.heights[i+g.width], d=g.heights[i+g.width+1];
  return (a+(u-x)*(b-a))*(1-(v-y))+(c+(u-x)*(d-c))*(v-y);
}
function landformElevation(lon,lat) { return landformElevationAtMercator(lon,merc(lat)); }

// Rasterize surveyed land around the visible DEM rows. One bit per sample
// keeps reservoir holes and islands aligned to the same grid as the heights.
const terrainMaskCanvas=document.createElement('canvas');
const terrainMaskContext=terrainMaskCanvas.getContext('2d',{willReadFrequently:true});
const terrainMaskStrips=new WeakMap();
function terrainLandStrip(grid,stripIndex){
  let strips=terrainMaskStrips.get(grid);
  if(!strips){strips=[];terrainMaskStrips.set(grid,strips);}
  if(strips[stripIndex])return strips[stripIndex];
  const top=stripIndex*128,rows=Math.min(128,grid.height-top),width=grid.width;
  terrainMaskCanvas.width=width;terrainMaskCanvas.height=rows;
  const sx=grid.colsPerDegree,sy=grid.rowsPerDegree;
  // A DEM vertex at column 0 / row 0 lies at the center of the mask pixel.
  const path=projectLandMask(grid.west-.5/sx,grid.northMerc-(top-.5)/sy,sx,sy,width,rows);
  terrainMaskContext.fill(path,'evenodd');
  const alpha=terrainMaskContext.getImageData(0,0,width,rows).data;
  const bits=new Uint8Array(Math.ceil(width*rows/8));
  for(let i=0;i<width*rows;i++)if(alpha[4*i+3]>=128)bits[i>>3]|=1<<(i&7);
  strips[stripIndex]=bits;
  return bits;
}
function terrainSampleIsLand(grid,col,row){
  const bits=terrainLandStrip(grid,row>>7),i=(row&127)*grid.width+col;
  return Boolean(bits[i>>3] & (1<<(i&7)));
}

// Draw only the visible inset, at display resolution or the DEM resolution,
// whichever is coarser. The completed basemap is reused during playback.
const cityShadeCanvas=document.createElement('canvas');
const cityShadeContext=cityShadeCanvas.getContext('2d');
let cityShadeImage;
function paintCityHillshade(ctx,W,H,xy,k) {
  const g=cityElevationGrid;
  const latAt=north=>Math.atan(Math.sinh(north*radians))/radians;
  const [left,top]=xy(g.west,latAt(g.northMerc));
  const cellWidth=k/g.colsPerDegree, cellHeight=k/g.rowsPerDegree;
  const x0=Math.max(0,left), y0=Math.max(0,top);
  const x1=Math.min(W,left+(g.width-1)*cellWidth), y1=Math.min(H,top+(g.height-1)*cellHeight);
  if (x0>=x1 || y0>=y1) return;
  const step=Math.max(1,cellWidth,cellHeight,(x1-x0)/720,(y1-y0)/640);
  const w=Math.ceil((x1-x0)/step),h=Math.ceil((y1-y0)/step);
  if (!cityShadeImage || cityShadeCanvas.width!==w || cityShadeCanvas.height!==h) {
    cityShadeCanvas.width=w;cityShadeCanvas.height=h;
    cityShadeImage=cityShadeContext.createImageData(w,h);
  }
  const out=new Uint32Array(cityShadeImage.data.buffer),dem=g.heights;
  const du=(x1-x0)/(w*cellWidth),dv=(y1-y0)/(h*cellHeight);
  // Broaden the derivative to a screen pixel when several cells fall within
  // it, retaining ridge silhouettes at the regional scale.
  const radius=Math.max(1,Math.round(Math.max(du,dv)*.5));
  const u0=(x0-left)/cellWidth+du*.5, v0=(y0-top)/cellHeight+dv*.5;
  const sun=sceneLight;
  for(let y=0;y<h;y++){
    const r=Math.min(g.height-1,Math.max(0,Math.round(v0+y*dv)));
    const upper=Math.max(0,r-radius),lower=Math.min(g.height-1,r+radius),row=r*g.width;
    const scale=g.degreePerMeter[r],edgeY=Math.min(r,g.height-1-r)/32;
    for(let x=0;x<w;x++){
      const c=Math.min(g.width-1,Math.max(0,Math.round(u0+x*du)));
      const i=y*w+x;
      if(dem[row+c]<=1){out[i]=0;continue;}
      const lo=Math.max(0,c-radius),hi=Math.min(g.width-1,c+radius);
      const gx=(dem[row+hi]-dem[row+lo])*scale*g.colsPerDegree/(hi-lo);
      const gy=(dem[lower*g.width+c]-dem[upper*g.width+c])*scale*g.rowsPerDegree/(lower-upper);
      const light=(-gx*sun.east+gy*sun.north+sun.up)/Math.sqrt(1+gx*gx+gy*gy)-sun.up;
      const edge=Math.min(1,edgeY,c/32,(g.width-1-c)/32);
      const alpha=Math.round(edge*sun.direct*Math.min(light>0?48:100,Math.abs(light)*(light>0?120:240)));
      out[i]=(alpha<<24)|(light>0?0xe5eddc:0x14110d);
    }
  }
  cityShadeContext.putImageData(cityShadeImage,0,0);
  ctx.save();
  ctx.clip(projectLandMask(g.west-left/k,g.northMerc+top/k,k,k,W,H),'evenodd');
  ctx.drawImage(cityShadeCanvas,x0,y0,x1-x0,y1-y0);
  ctx.restore();
}

// Sample the visible north/east height field along each camera column, nearest
// first. A nearer ridge occludes farther terrain in the same projected column.
const landformCanvas = document.createElement('canvas');
const landformContext = landformCanvas.getContext('2d');
let landformImage = null, landformDepth=null, contourElevations=null, occlusionScale=1, occlusionMargin=0;
function landformOccluded(x,y,forward) {
  if(!cam || !showTerrain || cam.pitch<30 || !landformDepth)return false;
  const xx=Math.floor(x*occlusionScale), yy=Math.floor(y*occlusionScale);
  if(xx<0 || yy<0 || xx>=landformCanvas.width || yy>=landformCanvas.height)return false;
  return forward>landformDepth[yy*landformCanvas.width+xx]+occlusionMargin;
}
function paintLandform(ctx,cam,W,H,k) {
  if (cam.pitch<8 || W<2 || H<2) return;
  const grid=landformGrid, nx=grid.width, ny=grid.height, fine=cityElevationGrid;
  const detailX=(grid.west-fine.west)*fine.colsPerDegree, detailY=(fine.northMerc-grid.northMerc)*fine.rowsPerDegree;
  const detailKx=fine.colsPerDegree/grid.colsPerDegree, detailKy=fine.rowsPerDegree/grid.rowsPerDegree;
  const normalsE=grid.normalE, normalsN=grid.normalN, roughness=grid.rough, sun=sceneLight;
  const width=Math.max(1, Math.ceil(Math.min(W,980))), height=Math.max(1, Math.round(H*width/W));
  if (!landformImage || landformCanvas.width!==width || landformCanvas.height!==height) {
    landformCanvas.width=width; landformCanvas.height=height;
    landformImage=landformContext.createImageData(width,height);
    landformDepth=new Float32Array(width*height);
  }
  const contours=terrainContoursVisible(cam,k);
  if(contours){
    if(contourElevations?.length!==width*height)contourElevations=new Float32Array(width*height);
    contourElevations.fill(0);
  }
  const pixels=new Uint32Array(landformImage.data.buffer);
  pixels.fill(0);
  landformDepth.fill(Infinity);
  const pxScale=height/H, pitch=cam.pitch*radians, yaw=cam.yaw*radians;
  const sp=Math.sin(pitch), cp=cam.pitch===90?0:Math.cos(pitch);
  const sy=Math.sin(yaw), cy=Math.cos(yaw);
  const midY=cam.groundCenterY, clip=cam.clipDepth;
  const depthMin=Math.max(-clip,cp ? (midY-H-grid.maximum*k*grid.degreePerMeter[0]*sp)/cp : -Infinity);
  const depthMax=Math.min(clip,cp ? (midY+2)/cp : Infinity);
  const du=sy*grid.colsPerDegree/k, dv=-cy*grid.rowsPerDegree/k;
  const uCenter=(centerX-grid.west)*grid.colsPerDegree;
  const vCenter=(grid.northMerc-centerY)*grid.rowsPerDegree;
  const pitchMix=Math.min(1,Math.max(0,(cam.pitch-8)/65));
  const edgeMix=Math.min(1,Math.max(0,(cam.pitch-74)/15));
  const baseStep=Math.max(.48/Math.max(Math.abs(du*detailKx),Math.abs(dv*detailKy)),Math.min(14,1.7/(pxScale*Math.max(.10,cp))));
  occlusionScale=width/W;
  occlusionMargin=Math.max(baseStep*2,k/fine.colsPerDegree*.8,5);
  for (let x=0; x<width; x++) {
    const across=(x+.5)*W/width-W/2;
    const u0=uCenter+across*cy*grid.colsPerDegree/k;
    const v0=vCenter+across*sy*grid.rowsPerDegree/k;
    let near=depthMin, far=depthMax;
    if (Math.abs(du)>1e-11) {
      const a=-u0/du, b=(nx-1.0001-u0)/du;
      near=Math.max(near,Math.min(a,b)); far=Math.min(far,Math.max(a,b));
    } else if (u0<0 || u0>=nx-1) continue;
    if (Math.abs(dv)>1e-11) {
      const a=-v0/dv, b=(ny-1.0001-v0)/dv;
      near=Math.max(near,Math.min(a,b)); far=Math.min(far,Math.max(a,b));
    } else if (v0<0 || v0>=ny-1) continue;
    if (far<=near) continue;
    const step=Math.max(baseStep,(far-near)/880);
    const su=step*du, sv=step*dv, rise=step*cp*pxScale;
    let u=u0+near*du, v=v0+near*dv, floor=(midY-near*cp)*pxScale;
    let horizon=Math.min(height,Math.round(floor)),previousZ=0,previousDepth=-Infinity;
    for (let depth=near; depth<=far && horizon>0; depth+=step,u+=su,v+=sv,floor-=rise) {
      const fu=detailX+u*detailKx,fv=detailY+v*detailKy;
      const high=fu>=0 && fv>=0 && fu<fine.width-1 && fv<fine.height-1;
      const sample=high?fine:grid, su=high?fu:u, sv=high?fv:v, stride=sample.width;
      const col=Math.max(0,Math.min(stride-2,Math.floor(su))), row=Math.max(0,Math.min(sample.height-2,Math.floor(sv)));
      const i=row*stride+col, fx=su-col, fy=sv-row, heights=sample.heights;
      const a=heights[i], b=heights[i+1], c=heights[i+stride], d=heights[i+stride+1];
      const east=b-a, twist=d-c-east;
      const z=a+fx*east+fy*(c-a+fx*twist);
      const meter=sample.degreePerMeter[row];
      const top=Math.max(0,Math.round(floor-z*meter*k*sp*pxScale));
      // The first sample is the near edge of the visible terrain. Start its
      // silhouette at the sampled surface, so the clip cannot expose a wall
      // extending all the way down to sea level.
      if(depth===near)horizon=Math.min(horizon,top+1);
      if (top>=horizon) continue;
      if (z>1) {
        let eastNormal,northNormal,slope;
        if (high) {
          // Average the two neighboring centered derivatives in each axis.
          // Bilinear interpolation keeps the light continuous across DEM cells.
          const left=col>0?1:0, right=col+2<stride?1:0, above=row>0?stride:0, below=row+2<sample.height?stride:0;
          const south=i+stride;
          const westG=(heights[i+1]-heights[i-left])*(1-fy)+(heights[south+1]-heights[south-left])*fy;
          const eastG=(heights[i+1+right]-a)*(1-fy)+(heights[south+1+right]-c)*fy;
          const northG=(c-heights[i-above])*(1-fx)+(d-heights[i+1-above])*fx;
          const southG=(heights[south+below]-a)*(1-fx)+(heights[south+1+below]-b)*fx;
          const gx=(westG*(1-fx)+eastG*fx)*meter*fine.colsPerDegree*.5;
          const gy=(northG*(1-fy)+southG*fy)*meter*fine.rowsPerDegree*.5;
          const inv=1/Math.sqrt(1+gx*gx+gy*gy);
          eastNormal=-gx*inv;northNormal=gy*inv;slope=Math.min(1,.26+(Math.abs(gx)+Math.abs(gy))*3);
        } else {
          const aWeight=(1-fx)*(1-fy), bWeight=fx*(1-fy), cWeight=(1-fx)*fy, dWeight=fx*fy, below=i+stride;
          eastNormal=(aWeight*normalsE[i]+bWeight*normalsE[i+1]+cWeight*normalsE[below]+dWeight*normalsE[below+1])/127;
          northNormal=(aWeight*normalsN[i]+bWeight*normalsN[i+1]+cWeight*normalsN[below]+dWeight*normalsN[below+1])/127;
          slope=(aWeight*roughness[i]+bWeight*roughness[i+1]+cWeight*roughness[below]+dWeight*roughness[below+1])/255;
        }
        const incidence=eastNormal*sun.east+northNormal*sun.north+Math.sqrt(Math.max(0,1-eastNormal*eastNormal-northNormal*northNormal))*sun.up;
        const fog=Math.max(0,Math.min(1,depth/(k*.9)+.4));
        let lit=28+19*sun.ambient+74*Math.max(-.16,incidence-.16)*sun.direct+fog*13;
        if(high){
          lit=39+12*sun.ambient+17*sun.direct*sun.up+fog*3+
            Math.max(-37,Math.min(65,128*sun.direct*(incidence-sun.up)));
        }
        const grey=nightLights?Math.round(15+fog*8+Math.min(1,z/1200)*5):Math.round(lit+Math.min(1,z/1400)*5);
        const lift=Math.min(1,(z-1)/(high?22:75));
        const opacity=high&&!nightLights ? 1 : .52*slope*(1-edgeMix)+.98*edgeMix;
        const alpha=Math.round(255*lift*Math.min(1,pitchMix*1.6)*opacity);
        const land=terrainSampleIsLand(sample,Math.round(su),Math.round(sv));
        const landColor=((grey+(nightLights?8:6))<<16)|((grey+5)<<8)|grey;
        const color=land ? (alpha<<24)|landColor : (0xff000000|(nightLights?0x1c150e:0x332c1a));
        const connect=contours && high && land && depth-previousDepth<3*step;
        const zStep=connect?(previousZ-z)/Math.max(1,horizon-top):0;
        for (let y=top; y<horizon; y++) {
          const index=y*width+x;
          pixels[index]=color;
          if(contours && high && land)contourElevations[index]=z+(y-top)*zStep;
          if(!land || alpha>0)landformDepth[index]=depth;
        }
      }
      previousDepth=depth;previousZ=z;horizon=top;
    }
  }
  if(contours){
    // Anti-alias 20 m isolines in screen space. A large change between adjacent
    // heights denotes an occluding ridge, not a vertical run of contour lines.
    for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
      const i=y*width+x,z=contourElevations[i];
      if(z<22)continue;
      const gx=Math.abs(contourElevations[i+1]-contourElevations[i-1])*.5;
      const gy=Math.abs(contourElevations[i+width]-contourElevations[i-width])*.5;
      const gradient=Math.max(gx,gy);
      if(gradient<.22 || gradient>7)continue;
      const band=Math.round(z/20),distance=Math.abs(z-band*20);
      const strength=(band%5===0?26:12)*Math.min(1,(k-6000)/6000);
      const lift=Math.max(0,Math.round(strength*(1-distance/Math.max(.6,gradient))));
      pixels[i]+=lift*0x010101;
    }
  }
  landformContext.putImageData(landformImage,0,0);
  ctx.save();
  ctx.imageSmoothingEnabled=true;
  ctx.drawImage(landformCanvas,0,0,W,H);
  ctx.restore();
}
