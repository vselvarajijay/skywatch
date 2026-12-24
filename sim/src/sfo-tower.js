// SFO's architectural profile, in metres above the field. The surveyed-in-map
// shaft and cab rings set the outline and the offset between the two volumes.
// The mapped tower shaft is contained by Terminal 2's roof. Clip the lower
// panels to that podium and composite the visible shaft over its host roof.
const sfoTowerPodium = buildings.airports.SFO.find(b=>b.cx===-122.382649 && b.cy===37.616955);
const sfoTowerModel = (() => {
  const tower = data.sfoTower;
  const shaft = tower.shaftCenterM, samples = 40;
  const eastMetres = 111319.490793 * Math.cos(tower.lat * Math.PI/180);
  const faces = [], aerials = [];
  const heading = Math.atan2(shaft[1],shaft[0]); // ribbon faces the terminal loop
  const white = (value, blue=0) => 'rgb('+value+','+(value+1)+','+(value+blue)+')';
  const world = ([x,y,z]) => [tower.lon+x/eastMetres,tower.lat+y/111319.490793,z/.3048];
  function addFace(points,material,seam,angle=null,finish='aluminum') {
    const floor=sfoTowerPodium?.height || 0;
    const exposed=[];
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const from=points[j], to=points[i];
      if((from[2]<floor)!==(to[2]<floor)){
        const f=(floor-from[2])/(to[2]-from[2]);
        exposed.push([from[0]+f*(to[0]-from[0]),from[1]+f*(to[1]-from[1]),floor]);
      }
      if(to[2]>=floor)exposed.push(to);
    }
    if(exposed.length<3)return;
    const vertices = exposed.map(world);
    const center = [0,0,0];
    for (const p of vertices) for(let i=0;i<3;i++) center[i]+=p[i]/vertices.length;
    faces.push({vertices,center,material,seam,angle,finish});
  }
  // Intersect a radial line with each mapped outline. Equal angles let the
  // different 17- and 19-vertex polygons share continuous surface panels.
  function rimRadius(outline,center,angle) {
    const dx=Math.cos(angle),dy=Math.sin(angle);
    for(let i=0;i<outline.length;i++) {
      const a=outline[i],b=outline[(i+1)%outline.length];
      const ex=b[0]-a[0],ey=b[1]-a[1],det=dx*ey-dy*ex;
      if(Math.abs(det)<1e-7)continue;
      const x=a[0]-center[0],y=a[1]-center[1];
      const along=(x*ey-y*ex)/det, across=(x*dy-y*dx)/det;
      if(along>0&&across>=-1e-6&&across<=1.000001)return along;
    }
    return 8;
  }
  const directions=Array.from({length:samples},(_,i)=>{
    const angle=heading+(i-.5)*(2*Math.PI/samples);
    return {angle,dx:Math.cos(angle),dy:Math.sin(angle),shaft:rimRadius(tower.shaftRingM,shaft,angle),cab:rimRadius(tower.cabRingM,[0,0],angle)};
  });
  function ring(z,factor,center,cab=false) {
    return directions.map(d=>{
      const radius=(cab?d.cab:d.shaft)*factor;
      return [center[0]+d.dx*radius,center[1]+d.dy*radius,z];
    });
  }
  function shell(lo,hi,style) {
    for(let i=0;i<samples;i++) {
      const next=(i+1)%samples, a=heading+i*(2*Math.PI/samples);
      const light=0;
      const [fill,seam,finish]=style(i,light);
      addFace([lo[i],lo[next],hi[next],hi[i]],fill,seam,a,finish);
    }
  }
  const ribbonStart=58.2-tower.ribbonHeightFt*.3048;
  const sections=[[0,.67],[ribbonStart,.58],[23,.565],[30,.57],[37,.605],
    [43,.66],[48,.731],[52,.81],[55,.88],[58.2,.965],[60,1]];
  const glazing=i=>Math.min(i,samples-i)<=2;
  function shaftPoint(z,factor) {
    const shift=1+.38*Math.pow(1-z/60,1.7);
    const vertices=ring(z,factor,[shaft[0]*shift,shaft[1]*shift]);
    // The west-facing glass falls slightly below the two cladding shoulders.
    if(z>52) for (let i=0;i<vertices.length;i++) {
      const gap=Math.acos(Math.cos(directions[i].angle-heading));
      vertices[i][2]-=2.4*Math.max(0,1-gap/.62)*((z-52)/8);
    }
    return vertices;
  }
  for(let j=1;j<sections.length;j++){
    const [z0,r0]=sections[j-1], [z1,r1]=sections[j];
    const lo=shaftPoint(z0,r0), hi=shaftPoint(z1,r1);
    shell(lo,hi,(i,light)=>{
      if(z0>=ribbonStart && z1<=58.21 && glazing(i)) {
        const level=Math.round(72+z1*.40);
        return ['rgb('+(level-36)+','+(level+55)+','+(level+94)+')','#365c75','ribbon'];
      }
      const metal=Math.round(170+(z1-z0)*.2);
      return [white(metal,5),'rgba(62,68,72,.12)'];
    });
  }
  // Only the glass receives the evenly spaced horizontal transoms.
  for(let z=ribbonStart+2.5;z<58;z+=2.5) {
    const end=sections.findIndex(section=>section[0]>=z);
    const [lo,a]=sections[end-1],[hi,b]=sections[end];
    const radius=a+(b-a)*(z-lo)/(hi-lo);
    const below=shaftPoint(z,radius*1.005), above=shaftPoint(z+.12,radius*1.005);
    for(let i=0;i<samples;i++) if(glazing(i)) {
      const n=(i+1)%samples;
      addFace([below[i],below[n],above[n],above[i]],'#3e6b80',null,null,'transom');
    }
  }
  const shellLip=shaftPoint(60,1);
  addFace(shellLip,white(142,3),'#89939a',null,'sill');
  // Faceted outward-sloping glass, dark sill, stepped eave and a shallow crown.
  const cabFoot=ring(59.8,.82,[0,0],true);
  const sill=ring(60.7,.83,[0,0],true),glassTop=ring(65.55,.985,[0,0],true);
  const eave=ring(65.7,1.06,[0,0],true),rim=ring(66.63,1.065,[0,0],true);
  const roof=ring(tower.heightFt*.3048,1.01,[0,0],true);
  shell(cabFoot,sill,()=>['#52646e','#363f45','sill']);
  shell(sill,glassTop,(i,light)=>{
    const blue=Math.round(74+((Math.floor(i/3)%3)-1)*5);
    return ['rgb('+(blue-28)+','+(blue+40)+','+(blue+67)+')',i%3===0?'#293e4a':null,'cab'];
  });
  shell(glassTop,eave,()=>['#94a6ac',null,'sill']);
  shell(eave,rim,(i,light)=>['#d6e6ed',null,'crown']);
  shell(rim,roof,(i,light)=>['#e1ecf2',null,'crown']);
  addFace(roof,'#dce7e9','#879ba5',null,'roof');
  const topZ=tower.heightFt*.3048;
  for (const [x,y,length] of [[-4,-3,2.05],[-3,3,1.3],[1,4,2.65],[4,-2,1.65],[1,-4,1.05]]) {
    aerials.push([world([x,y,topZ]),world([x,y,topZ+length])]);
  }
  return {faces,aerials};
})();

// The real tower has a blue backlit glass ribbon. Treat aluminum, cab glazing
// and the narrow crown as separate materials so the silhouette reads at night.
let towerLightLevel=-1;
function updateTowerNightPalette(intensity) {
  if(intensity===towerLightLevel)return;
  towerLightLevel=intensity;
  const strength=Math.sqrt(intensity);
  const palette={
    aluminum:[[60,73,84],[116,142,159]],
    ribbon:[[39,77,103],[98,199,255]],
    cab:[[32,62,81],[96,162,193]],
    sill:[[50,66,76],[88,118,135]],
    roof:[[101,122,137],[187,215,230]],
    crown:[[119,141,153],[228,245,252]],
    transom:[[38,61,75],[59,115,148]]
  };
  for(const face of sfoTowerModel.faces){
    const [dim,lit]=palette[face.finish];
    const facet=face.angle===null?1:.85+.15*Math.cos(face.angle-2.4);
    face.nightMaterial='rgb('+dim.map((c,i)=>Math.round((c+(lit[i]-c)*strength)*facet)).join(',')+')';
  }
}

function paintSFOTower(ctx,camera,width,height,scale) {
  if(!camera || scale<3200 || camera.pitch<2)return;
  const t=data.sfoTower;
  if(!camera.withinDepth(t.lon,t.lat))return;
  const field=airfieldElevation('SFO');
  const foot=camera.project(t.lon,t.lat,field), top=camera.project(t.lon,t.lat,field+t.heightFt);
  const extent=18*scale/(111319.490793*Math.cos(t.lat*Math.PI/180))+4;
  if(top[0]<-extent || top[0]>width+extent || foot[1]<-extent || top[1]>height+extent)return;
  const vertical=Math.abs(foot[1]-top[1]);
  if(vertical<1.25)return;
  const project=p=>camera.project(p[0],p[1],field+p[2]);
  const depth=p=>camera.depth(p[0],p[1],field+p[2]);
  if(nightLights)updateTowerNightPalette(nightIntensity);
  const sorted=sfoTowerModel.faces.map(f=>({face:f,depth:depth(f.center)})).sort((a,b)=>b.depth-a.depth);
  orbitTowerFaces=sorted;
  ctx.save();
  ctx.globalAlpha*=Math.min(1,(scale-3200)/2600);
  ctx.lineJoin='round';
  for (const {face} of sorted) {
    const pixels=face.vertices.map(project);
    // All side rings have counterclockwise world-space winding. Top-surface
    // and visible wall loops have negative signed area on the y-down canvas.
    const [a,b,c]=pixels;
    if((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>1e-6)continue;
    ctx.beginPath();ctx.moveTo(a[0],a[1]);
    for(let i=1;i<pixels.length;i++)ctx.lineTo(pixels[i][0],pixels[i][1]);
    ctx.closePath();ctx.fillStyle=nightLights?face.nightMaterial:face.material;ctx.fill();
    // A fine same-colour stroke closes antialias cracks across adjoining panels.
    ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=.55;ctx.stroke();
    if(!nightLights && face.angle!==null){
      const incidence=sceneLight.east*Math.cos(face.angle)+sceneLight.north*Math.sin(face.angle);
      const shade=incidence*sceneLight.direct;
      ctx.save();
      ctx.globalAlpha*=Math.min(.38,Math.abs(shade)*.38+(shade<0 ? .04 : 0));
      ctx.fillStyle=shade>0?'#f2e8d4':'#10171b';ctx.fill();ctx.restore();
    }
    if(face.seam && vertical>30) {
      ctx.strokeStyle=face.seam;ctx.lineWidth=vertical>80?.55:.35;ctx.stroke();
    }
  }
  if(vertical>18){
    ctx.lineCap='round';ctx.strokeStyle='#b4bec0';ctx.lineWidth=vertical>70?.78:.55;
    ctx.beginPath();
    for(const [lo,hi] of sfoTowerModel.aerials){const a=project(lo),b=project(hi);ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);}
    ctx.stroke();
  }
  ctx.restore();
}
