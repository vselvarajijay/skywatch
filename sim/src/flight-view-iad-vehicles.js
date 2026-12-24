// Moving ground scenery shares the airport's field elevation and the aircraft
// camera. These units never enter the recorded-contact or label collections.
const flightLoungeMeshes=new Map();
let flightLoungeRaster=null;
function flightLoungeMesh(model,pixelsPerMetre){
  const minimumArea=pixelsPerMetre<1?.65:pixelsPerMetre<3?.12:0;
  const full=iadVehicleMesh(model);
  if(!minimumArea)return full;
  const key=model+'/'+minimumArea;
  if(flightLoungeMeshes.has(key))return flightLoungeMeshes.get(key);
  // At apron-wide distances the handles, individual rivets and rubber seams
  // are subpixel. Keep the exterior panels, windows, tires and roof outlines.
  const vertices=[],faces=[],indices=new Map();
  for(const face of full.faces){
    const origin=full.vertices[face.ids[0]];
    let area=0;
    for(let i=2;i<face.ids.length;i++){
      const b=full.vertices[face.ids[i-1]],c=full.vertices[face.ids[i]];
      const u=b.map((n,j)=>n-origin[j]),v=c.map((n,j)=>n-origin[j]);
      area+=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])*.5;
    }
    if(area<minimumArea)continue;
    const ids=face.ids.map(id=>{
      if(!indices.has(id)){indices.set(id,vertices.length);vertices.push(full.vertices[id]);}
      return indices.get(id);
    });
    faces.push({...face,ids});
  }
  const result={vertices,faces};flightLoungeMeshes.set(key,result);return result;
}
function visibleFlightLounges(camera,width,height){
  const visible=[],feet=airfieldElevation('IAD');
  for(const vehicle of iadLounges.positions(time)){
    const view=camera.toView(vehicle.lon,vehicle.lat,feet),radius=12;
    if(view.z+radius<camera.near || view.z>camera.focal*12 ||
       Math.abs(view.x)>(view.z+radius)*width/(2*camera.focal)+radius ||
       Math.abs(view.y)>(view.z+radius)*height/(2*camera.focal)+radius)continue;
    visible.push({vehicle,view});
  }
  return visible;
}
function drawFlightLounge(ctx,camera,contact,fog){
  const {vehicle,view}=contact,W=camera.width,H=camera.height;
  const heading=(vehicle.bodyHeading??vehicle.heading)*radians;
  const relative=heading-camera.heading*radians,s=Math.sin(relative),c=Math.cos(relative);
  const pitch=camera.pitch*radians,sp=Math.sin(pitch),cp=Math.cos(pitch);
  const mesh=flightLoungeMesh(vehicle.model,camera.focal/Math.max(camera.near,view.z));
  const vertices=mesh.vertices.map(([x,y,z])=>{
    const forward=-s*x+c*y;
    return [view.x+c*x+s*y,view.y-sp*forward+cp*z,view.z+cp*forward+sp*z];
  });
  let left=W,right=0,top=H,bottom=0,far=-Infinity,nearClipped=false;
  const projected=vertices.map(([x,y,z])=>{
    if(z<camera.near){nearClipped=true;return null;}
    const scale=camera.focal/z,px=W*.5+x*scale,py=H*.5-y*scale;
    left=Math.min(left,px);right=Math.max(right,px);top=Math.min(top,py);bottom=Math.max(bottom,py);
    far=Math.max(far,z);return [px,py,1/z];
  });
  if(far<camera.near)return;
  // A face cut by the lens can cover pixels outside every front vertex.
  if(nearClipped){left=top=0;right=W;bottom=H;}
  left=Math.max(0,Math.floor(left));top=Math.max(0,Math.floor(top));
  const w=Math.min(W,Math.ceil(right))-left,h=Math.min(H,Math.ceil(bottom))-top;
  if(w<1 || h<1)return;
  const surface=flightLoungeRaster??=(document.createElement('canvas'));
  if(surface.width!==w)surface.width=w;
  if(surface.height!==h)surface.height=h;
  const pen=surface.getContext('2d'),pixels=pen.createImageData(w,h),depth=new Float32Array(w*h);
  const triangle=iadVehicleTriangleRaster(pixels,depth,2e-10);
  for(const p of projected)if(p){p[0]-=left;p[1]-=top;}
  const light=sceneLight??{east:-.44,north:-.48,up:.76},sh=Math.sin(heading),ch=Math.cos(heading);
  const lighting=[ch*light.east-sh*light.north,sh*light.east+ch*light.north,light.up];
  const forward=cp*view.z-sp*view.y;
  const eye=[-c*view.x+s*forward,-s*view.x-c*forward,-sp*view.z-cp*view.y];
  for(const face of mesh.faces){
    let path;
    if(nearClipped){
      path=[];let prev=face.ids.at(-1);
      for(const id of face.ids){
        const a=vertices[prev],b=vertices[id];
        if(Boolean(projected[prev])!==Boolean(projected[id])){
          const t=(camera.near-a[2])/(b[2]-a[2]),scale=camera.focal/camera.near;
          path.push([W*.5+(a[0]+(b[0]-a[0])*t)*scale-left,H*.5-(a[1]+(b[1]-a[1])*t)*scale-top,1/camera.near]);
        }
        if(projected[id])path.push(projected[id]);
        prev=id;
      }
    }else path=face.ids.map(id=>projected[id]);
    const color=iadVehicleFaceColor(face,lighting,eye,nightLights);
    for(let i=2;i<path.length;i++)triangle(path[0],path[i-1],path[i],color);
  }
  // In a bank the scenery buffers stay level. Look up each displayed pixel there.
  const place=camera.scenePoint??((x,y)=>({x,y}));
  const corners=[place(left,top),place(left+w,top),place(left,top+h),place(left+w,top+h)];
  const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y);
  const faces=flightStructureScene?.occludersInBounds(Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys),far)??[];
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const k=j*w+i;
    if(!depth[k])continue;
    const {x,y}=place(left+i+.5,top+j+.5),z=1/depth[k];
    if(flightViewTerrainOccluded(x,y,z) || (faces.length && flightStructureScene.occluded(x,y,z,faces,.02)))pixels.data[k*4+3]=0;
  }
  pen.putImageData(pixels,0,0);
  ctx.globalAlpha=fog?1-flightFogOpacity(fog,Math.hypot(view.x,view.y,view.z)):1;
  ctx.drawImage(surface,left,top);
}
