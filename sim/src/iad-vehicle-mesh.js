// The map's vehicles share a metre-scale mesh. Depth testing keeps glass,
// cab recesses and wheel wells visible correctly at either end of the apron.
const iadVehicleModels=new Map(),iadVehicleSprites=new Map();
let iadSpritePixels=0;

function iadVehicleMesh(model){
  if(iadVehicleModels.has(model))return iadVehicleModels.get(model);
  const vertices=[],faces=[],indices=new Map();
  function vertex(p){
    const key=p.join(',');
    if(!indices.has(key)){indices.set(key,vertices.length);vertices.push(p);}
    return indices.get(key);
  }
  function face(points,color){
    const a=points[0],b=points.find(p=>p.some((n,i)=>n!==a[i]));
    if(!b)return;
    const u=b.map((n,i)=>n-a[i]);
    let normal,len=0;
    for(const c of points.slice(2)){
      const v=c.map((n,i)=>n-a[i]);
      normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
      len=Math.hypot(...normal);
      if(len>=1e-9)break;
    }
    if(len<1e-9)return;
    const rgb=parseInt(color.slice(1),16);
    faces.push({ids:points.map(vertex),normal:normal.map(n=>n/len),rgb:[rgb>>>16,(rgb>>>8)&255,rgb&255]});
  }
  function box(x0,x1,y0,y1,z0,z1,colors){
    const a=[x0,y0,z0],b=[x1,y0,z0],c=[x1,y1,z0],d=[x0,y1,z0];
    const A=[x0,y0,z1],B=[x1,y0,z1],C=[x1,y1,z1],D=[x0,y1,z1];
    const side=typeof colors==='string'?colors:colors.side,end=colors.end??side,roof=colors.roof??side;
    face([a,A,D,d],side);face([b,c,C,B],side);
    face([a,b,B,A],end);face([d,D,C,c],end);
    face([A,B,C,D],roof);face([a,d,c,b],colors.bottom??side);
  }
  function wheel(x,y,z,r,width){
    const steps=28,w=width/2;
    const ring=(offset,radius)=>Array.from({length:steps},(_,i)=>{
      const theta=2*Math.PI*i/steps;
      return [x+offset,y+radius*Math.cos(theta),z+radius*Math.sin(theta)];
    });
    const profile=[[-w,.64],[-w,.88],[-w*.70,.99],[w*.70,.99],[w,.88],[w,.64]];
    const bands=profile.map(([s,t])=>ring(s,r*t));
    const rubber=['#25292b','#333739','#272b2c','#35393a','#272b2d'];
    for(let j=0;j<bands.length-1;j++)for(let i=0;i<steps;i++){
      const n=(i+1)%steps;face([bands[j][i],bands[j+1][i],bands[j+1][n],bands[j][n]],rubber[j]);
    }
    for(const s of [-1,1]){
      face(ring(s*w,.646*r),'#393e40');face(ring(s*(w+.012),r*.53),'#8b918e');
      face(ring(s*(w+.018),r*.43),'#656c6a');face(ring(s*(w+.025),r*.20),'#a2a8a3');
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4,cy=y+.32*r*Math.cos(a),cz=z+.32*r*Math.sin(a);
        face(Array.from({length:6},(_,j)=>[x+s*(w+.024),cy+.051*r*Math.cos(j*Math.PI/3),cz+.051*r*Math.sin(j*Math.PI/3)]),'#c4c5b9');
      }
    }
  }
  const mesh={face,box,wheel};
  if(model==='plane-mate')buildIadPlaneMate(mesh);else buildIadLoungeBody(mesh);
  const result={vertices,faces};iadVehicleModels.set(model,result);return result;
}

// Both map sprites and perspective cockpit geometry use the same face shader
// and depth-tested triangle fill. Perspective vertices provide inverse depth.
const iadLittleEndian=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
function iadVehicleFaceColor(face,light,eye,night){
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const sun=dot(face.normal,light)*(dot(face.normal,eye)<0?-1:1);
  const shade=night?.67+.18*Math.max(0,sun):.84+.22*Math.max(0,sun);
  const [r,g,b]=face.rgb.map(channel=>Math.min(255,Math.round(channel*shade)));
  return iadLittleEndian?(r|(g<<8)|(b<<16)|0xff000000):((r<<24)|(g<<16)|(b<<8)|255);
}
function iadVehicleTriangleRaster(pixels,depth,epsilon){
  const w=pixels.width,h=pixels.height,colors=new Uint32Array(pixels.data.buffer);
  return function triangle(a,b,c,packed){
    const abx=b[0]-a[0],aby=b[1]-a[1],acx=c[0]-a[0],acy=c[1]-a[1];
    const area=abx*acy-aby*acx;
    if(Math.abs(area)<1e-7)return;
    const left=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0])-.5)),right=Math.min(w-1,Math.floor(Math.max(a[0],b[0],c[0])-.5));
    const top=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1])-.5)),bottom=Math.min(h-1,Math.floor(Math.max(a[1],b[1],c[1])-.5));
    const du=acy/area,dv=-aby/area,dzu=b[2]-a[2],dzv=c[2]-a[2];
    for(let y=top;y<=bottom;y++){
      const ox=left+.5-a[0],oy=y+.5-a[1];
      let u=(ox*acy-oy*acx)/area,v=(abx*oy-aby*ox)/area,i=y*w+left;
      for(let x=left;x<=right;x++,i++,u+=du,v+=dv){
        if(u<-.000001 || v<-.000001 || u+v>1.000001)continue;
        const z=a[2]+u*dzu+v*dzv;
        if(z<depth[i]-epsilon-Math.abs(z)*1e-7)continue;
        depth[i]=z;colors[i]=packed;
      }
    }
  };
}

// Rasterize the small transparent vehicle sprite with a per-pixel depth buffer.
// Long side panels can overlap the short end cabs at oblique angles. Sorting
// whole faces by their centers would intermittently hide the doors or windows.
function iadVehicleSprite(model,horizontal,vertical,density,light,night){
  const key=[model,density,night,...horizontal,...vertical,...light].join('/');
  const cached=iadVehicleSprites.get(key);
  if(cached){iadVehicleSprites.delete(key);iadVehicleSprites.set(key,cached);return cached;}
  const {vertices,faces}=iadVehicleMesh(model);
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const [rx,ry,rz]=horizontal,[dx,dy,dz]=vertical;
  const near=[dy*rz-dz*ry,dz*rx-dx*rz,dx*ry-dy*rx];
  const projected=vertices.map(p=>[density*dot(p,horizontal),density*dot(p,vertical),dot(p,near)]);
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const [x,y] of projected){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
  x0=Math.floor(x0)-1;y0=Math.floor(y0)-1;
  const w=Math.ceil(x1)-x0+2,h=Math.ceil(y1)-y0+2;
  for(const p of projected){p[0]-=x0;p[1]-=y0;}
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true}),pixels=ctx.createImageData(w,h);
  const depth=new Float32Array(w*h).fill(-Infinity);
  const triangle=iadVehicleTriangleRaster(pixels,depth,.00002);
  for(const face of faces){
    const packed=iadVehicleFaceColor(face,light,near,night);
    const ids=face.ids,a=projected[ids[0]];
    for(let j=1;j+1<ids.length;j++)triangle(a,projected[ids[j]],projected[ids[j+1]],packed);
  }
  ctx.putImageData(pixels,0,0);
  const sprite={canvas,x0,y0,density,ctx};
  iadVehicleSprites.set(key,sprite);iadSpritePixels+=w*h;
  while(iadSpritePixels>2200000 && iadVehicleSprites.size>1){
    const oldest=iadVehicleSprites.keys().next().value,old=iadVehicleSprites.get(oldest).canvas;
    iadSpritePixels-=old.width*old.height;iadVehicleSprites.delete(oldest);
  }
  return sprite;
}

function paintIadLounge(c,vehicle,project,scale,selected=false,minimumScale=.70){
  const [cx,cy]=project(vehicle.lon,vehicle.lat,0);
  const angle=(vehicle.bodyHeading??vehicle.heading)*Math.PI/180,sin=Math.sin(angle),cos=Math.cos(angle);
  const lonM=111320*Math.cos(vehicle.lat*Math.PI/180),latM=111132;
  const right=project(vehicle.lon+cos/lonM,vehicle.lat-sin/latM,0);
  const forward=project(vehicle.lon+sin/lonM,vehicle.lat+cos/latM,0),up=project(vehicle.lon,vehicle.lat,1);
  const displayScale=Math.max(scale,minimumScale),round=v=>Math.round(v*256)/256;
  const horizontal=[right[0]-cx,forward[0]-cx,up[0]-cx].map(v=>round(v/scale));
  const vertical=[right[1]-cy,forward[1]-cy,up[1]-cy].map(v=>round(v/scale));
  const light=sceneLight??{east:-.44,north:-.48,up:.76};
  const lighting=[cos*light.east-sin*light.north,sin*light.east+cos*light.north,light.up].map(v=>Math.round(v*16)/16);
  const density=Math.max(3,Math.min(48,2**Math.ceil(Math.log2(displayScale*(window.devicePixelRatio || 1)*1.5))));
  const sprite=iadVehicleSprite(vehicle.model,horizontal,vertical,density,lighting,nightLights);
  const factor=displayScale/density,left=cx+factor*sprite.x0,top=cy+factor*sprite.y0;
  const width=sprite.canvas.width*factor,height=sprite.canvas.height*factor;
  c.save();
  // Project the contact shadow and selection outline onto the same tarmac
  // plane as the tires so they flatten naturally at a ground-level angle.
  if(Math.abs(horizontal[0]*vertical[1]-horizontal[1]*vertical[0])>.008){
    c.save();
    c.transform(horizontal[0]*displayScale,vertical[0]*displayScale,horizontal[1]*displayScale,vertical[1]*displayScale,cx,cy);
    c.fillStyle='#0a101361';c.beginPath();c.ellipse(.16,.12,2.34,8.18,0,0,2*Math.PI);c.fill();
    if(selected){
      c.strokeStyle='#9fd9c0a0';c.lineWidth=Math.max(.045,1/displayScale);
      c.beginPath();c.roundRect(-3.05,-9,6.1,18,1.4);c.stroke();
    }
    c.restore();
  }
  c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  c.drawImage(sprite.canvas,left,top,width,height);c.restore();
  return {x:cx,y:cy,left,top,width,height,sprite,factor};
}
