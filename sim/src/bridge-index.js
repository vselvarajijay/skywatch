// Both the city buildings and TIGER roads may contain geometry for the same
// crossings. Mask only the modeled deck corridors, leaving island roads intact.
const bridgeCorridors=(()=>{
  const result=[];
  for(const bridge of [data.goldenGate,data.bayBridge]) {
    for(const {line,widthM} of bridge.deckCorridors) {
      const points=line.map(([lon,lat])=>[lon,merc(lat)]);
      const margin=(widthM/2+7)/(111319.49*Math.cos(line[0][1]*radians));
      const box=[Infinity,Infinity,-Infinity,-Infinity];
      const legs=[];
      for(let i=1;i<points.length;i++){
        const [x,y]=points[i-1],[u,v]=points[i],dx=u-x,dy=v-y;
        if(!dx&&!dy)continue;
        const bounds=[Math.min(x,u)-margin,Math.min(y,v)-margin,Math.max(x,u)+margin,Math.max(y,v)+margin];
        for(let n=0;n<4;n++)box[n]=(n<2?Math.min:Math.max)(box[n],bounds[n]);
        legs.push({bounds,x,y,dx,dy,inv:1/(dx*dx+dy*dy)});
      }
      result.push({box,legs,radiusSquared:margin*margin});
    }
  }
  return result;
})();
function bridgeContains(x,y) {
  for(const {box,legs,radiusSquared} of bridgeCorridors){
    if(x<box[0] || y<box[1] || x>box[2] || y>box[3])continue;
    for(const {bounds,x:ax,y:ay,dx,dy,inv} of legs){
      if(x<bounds[0] || y<bounds[1] || x>bounds[2] || y>bounds[3])continue;
      const a=x-ax,b=y-ay,f=clamp((a*dx+b*dy)*inv,0,1);
      if((a-f*dx)**2+(b-f*dy)**2<=radiusSquared)return true;
    }
  }
  return false;
}
function bridgeRoadSegments(coords) {
  // Only resample features that reach a modeled crossing. The road first and
  // last vertices rarely coincide with the surveyed beginning of an elevated deck.
  let w=Infinity,e=-Infinity,s=Infinity,n=-Infinity;
  for(let j=0;j<coords.length;j+=3){
    w=Math.min(w,coords[j]);e=Math.max(e,coords[j]);s=Math.min(s,coords[j+1]);n=Math.max(n,coords[j+1]);
  }
  if(!bridgeCorridors.some(({box})=>w<=box[2]&&e>=box[0]&&s<=box[3]&&n>=box[1]))return {coords};
  const out=[coords[0],coords[1],coords[2]], deckMask=[false];
  let hasDeck=false;
  for(let j=3;j<coords.length;j+=3){
    const x=coords[j-3],y=coords[j-2],z=coords[j-1];
    const dx=coords[j]-x,dy=coords[j+1]-y,dz=coords[j+2]-z;
    const parts=Math.max(1,Math.ceil(Math.hypot(dx,dy)/.00022));
    for(let p=1;p<=parts;p++){
      const t=p/parts,mid=(p-.5)/parts,inside=bridgeContains(x+mid*dx,y+mid*dy);
      out.push(x+t*dx,y+t*dy,z+t*dz);deckMask.push(inside);hasDeck ||= inside;
    }
  }
  return hasDeck?{coords:new Float64Array(out),deckMask:Uint8Array.from(deckMask)}:{coords};
}
