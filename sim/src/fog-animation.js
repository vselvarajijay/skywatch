// Estimate intermediate cloud shapes in the satellite image's native grid.
// Aircraft, map gestures and the weather all share the same replay clock.
function createFogAnimation(layer,images,scans,bounds,motion,paintVolume=null){
  const pen=layer.getContext('2d');
  const texture=document.createElement('canvas'),texturePen=texture.getContext('2d');
  let blendImage,textureTime=-Infinity;
  let pair=null,lastKey='';

  function readScan(image){
    const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
    const context=c.getContext('2d',{willReadFrequently:true});context.drawImage(image,0,0);
    const rgba=context.getImageData(0,0,c.width,c.height).data;
    const pixels=new Float32Array(rgba.length);
    for(let i=0;i<rgba.length;i+=4){
      const alpha=rgba[i+3]/255;
      for(let j=0;j<3;j++)pixels[i+j]=rgba[i+j]*alpha;
      pixels[i+3]=rgba[i+3];
    }
    return pixels;
  }

  function expandFlow(encoded){
    const {width,height,cols,rows,unitsPerPixel}=motion;
    const packed=Int8Array.from(atob(encoded),c=>c.charCodeAt(0));
    const field=new Float32Array(width*height*2);
    for(let y=0;y<height;y++){
      const v=y*(rows-1)/(height-1),row=Math.min(rows-2,Math.floor(v)),fy=v-row;
      for(let x=0;x<width;x++){
        const u=x*(cols-1)/(width-1),col=Math.min(cols-2,Math.floor(u)),fx=u-col;
        const i=(row*cols+col)*2,k=(y*width+x)*2;
        for(let j=0;j<2;j++){
          const a=packed[i+j],b=packed[i+2+j],c=packed[i+2*cols+j],d=packed[i+2*cols+2+j];
          field[k+j]=((a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy)/unitsPerPixel;
        }
      }
    }
    return field;
  }

  function prepare(index){
    const vectors=motion?.pairs[index],first=images[index],second=images[index+1];
    const next={index,first,second,steps:1,frames:new Map()};
    next.start=pair?.second===first?pair.end:readScan(first);
    next.end=readScan(second);
    if(vectors && vectors.from===scans[index].sec && vectors.to===scans[index+1].sec &&
       first.width===motion.width && first.height===motion.height &&
       second.width===first.width && second.height===first.height){
      next.forward=expandFlow(vectors.forward);next.backward=expandFlow(vectors.backward);
      // Keep adjacent warped shapes within about one native pixel of motion.
      let max=0;
      for(const flow of [next.forward,next.backward]){
        for(let i=0;i<flow.length;i+=2)max=Math.max(max,flow[i]*flow[i]+flow[i+1]*flow[i+1]);
      }
      next.steps=Math.max(1,Math.ceil(Math.sqrt(max)));
    }
    pair=next;
  }

  function accumulate(pixels,w,h,x,y,weight,out,dest){
    x=clamp(x,0,w-1);y=clamp(y,0,h-1);
    const ix=Math.min(w-2,Math.floor(x)),iy=Math.min(h-2,Math.floor(y));
    const fx=x-ix,fy=y-iy,i=4*(iy*w+ix),below=i+4*w;
    const a=weight*(1-fx)*(1-fy),b=weight*fx*(1-fy),c=weight*(1-fx)*fy,d=weight*fx*fy;
    for(let j=0;j<4;j++)out[dest+j]+=a*pixels[i+j]+b*pixels[i+4+j]+c*pixels[below+j]+d*pixels[below+4+j];
  }

  function warped(step){
    if(step===0)return pair.start;
    if(step===pair.steps)return pair.end;
    if(pair.frames.has(step))return pair.frames.get(step);
    const w=pair.first.width,h=pair.first.height,t=step/pair.steps;
    const out=new Float32Array(w*h*4),{forward,backward,start,end}=pair;
    for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k+=2){
      const i=k*2;
      if(!forward[k] && !forward[k+1] && !backward[k] && !backward[k+1]){
        for(let j=i;j<i+4;j++)out[j]=start[j]+(end[j]-start[j])*t;
      }else{
        accumulate(start,w,h,x-t*forward[k],y-t*forward[k+1],1-t,out,i);
        accumulate(end,w,h,x-(1-t)*backward[k],y-(1-t)*backward[k+1],t,out,i);
      }
    }
    if(pair.frames.size>=4)pair.frames.delete(pair.frames.keys().next().value);
    pair.frames.set(step,out);
    return out;
  }

  function interpolated(seconds,index){
    if(textureTime===seconds && pair?.index===index)return texture;
    if(pair?.index!==index)prepare(index);
    if(!blendImage || texture.width!==pair.first.width || texture.height!==pair.first.height){
      texture.width=pair.first.width;texture.height=pair.first.height;
      blendImage=texturePen.createImageData(texture.width,texture.height);
    }
    const progress=clamp((seconds-scans[index].sec)/(scans[index+1].sec-scans[index].sec),0,1)*pair.steps;
    const step=Math.floor(progress),mix=progress-step;
    const a=warped(step),b=mix?warped(step+1):a,out=blendImage.data;
    // Blend once on the native scan grid before scaling it onto the map.
    // Premultiplication preserves the density of translucent cloud edges.
    for(let i=0;i<out.length;i+=4){
      const alpha=a[i+3]+mix*(b[i+3]-a[i+3]);
      out[i+3]=alpha;
      if(alpha<.5)continue;
      const unpremultiply=255/alpha;
      for(let j=i;j<i+3;j++)out[j]=(a[j]+mix*(b[j]-a[j]))*unpremultiply;
    }
    texturePen.putImageData(blendImage,0,0);
    textureTime=seconds;
    return texture;
  }

  return function drawFog(index,seconds,{pose,ratio,width,height,visible,camera,xy,scale}){
    layer.hidden=!visible || index<0;
    if(layer.hidden){lastKey='';return;}
    const end=index===scans.length-1;
    const volumeWeight=paintVolume && camera?clamp((camera.pitch-6)/12,0,1):0;
    const key=[pose,width,height,ratio,index,end && !volumeWeight?0:seconds].join('|');
    if(key===lastKey)return;
    lastKey=key;
    const w=Math.round(width*ratio),h=Math.round(height*ratio);
    if(layer.width!==w)layer.width=w;
    if(layer.height!==h)layer.height=h;
    pen.setTransform(1,0,0,1,0,0);pen.clearRect(0,0,w,h);
    let image;
    const currentImage=()=>image??=(end || seconds<=scans[index].sec?images[index]:interpolated(seconds,index));
    const paint=(ctx,frame)=>{
      const [west,south,east,north]=bounds;
      const [x,y]=frame.xy(west,north),[right,bottom]=frame.xy(east,south);
      if(right<=0 || bottom<=0 || x>=frame.width || y>=frame.height)return;
      ctx.drawImage(currentImage(),x,y,right-x,bottom-y);
    };
    if(paintVolume)layer.style.opacity=String(.75+.25*volumeWeight);
    if(volumeWeight<1){
      pen.save();pen.globalAlpha=1-volumeWeight;
      if(camera)camera.drawPlane(pen,ratio,paint);
      else{pen.setTransform(ratio,0,0,ratio,0,0);paint(pen,{width,height,xy});}
      pen.restore();
    }
    if(volumeWeight){
      pen.save();pen.globalAlpha=volumeWeight;
      paintVolume(pen,{camera,ratio,width,height,seconds,index,image:currentImage(),scale});
      pen.restore();
    }
  };
}
