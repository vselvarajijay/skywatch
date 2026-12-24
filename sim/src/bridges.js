// Geographic solids, cables and lights share the deck coordinate system. Prepare
// Mercator positions once so orbiting the map only requires a linear transform.
const bayBridgeModels=[];
function getBayBridgeModel(index){
  return bayBridgeModels[index]??=(index===0?prepareBridge(buildGoldenGate,data.goldenGate,true):
    prepareBridge(buildBayBridge,data.bayBridge,false));
}
function prepareBridge(build,source,golden) {
  const vertices=[], primitives=[], shared=new Map();
  const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  function vertex(p) {
    const key=p.join(',');
    if(shared.has(key))return shared.get(key);
    const lon=p[0],north=merc(p[1]),alt=p[2],up=alt/(111319.491*Math.cos(p[1]*radians));
    const index=vertices.length;
    vertices.push({lon,north,alt,up,x:0,y:0,f:0,d:0,hidden:false});
    shared.set(key,index);
    box[0]=Math.min(box[0],lon);box[3]=Math.max(box[3],lon);
    box[1]=Math.min(box[1],north);box[4]=Math.max(box[4],north);
    box[2]=Math.min(box[2],up);box[5]=Math.max(box[5],up);
    return index;
  }
  function append(type,points,kind,widthM,minScale,gain=1) {
    const ids=points.map(vertex), count=ids.length;
    let altitude=0,e=0,n=0,u=0;
    for(const id of ids)altitude+=vertices[id].alt/count;
    if(type==='face'){
      // Sum the oriented triangle areas around the face perimeter.
      const a=vertices[ids[0]];
      for(let j=1;j<count-1;j++){
        const b=vertices[ids[j]],c=vertices[ids[j+1]];
        const bx=b.lon-a.lon,by=b.north-a.north,bz=b.up-a.up;
        const cx=c.lon-a.lon,cy=c.north-a.north,cz=c.up-a.up;
        e+=by*cz-bz*cy;n+=bz*cx-bx*cz;u+=bx*cy-by*cx;
      }
      const len=Math.hypot(e,n,u)||1;e/=len;n/=len;u/=len;
    }
    primitives.push({type,ids,kind,widthM,minScale,gain,altitude,e,n,u});
  }
  const builder={
    face(points,kind,minScale=0){if(points.length>=3)append('face',points,kind,0,minScale);},
    line(points,kind,widthM=1,minScale=0){
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];
        const ground=Math.hypot((b[0]-a[0])*Math.cos(a[1]*radians),b[1]-a[1])*111319.491;
        const steps=Math.max(1,Math.ceil(Math.hypot(ground,b[2]-a[2])/56));
        let from=a;
        for(let j=1;j<=steps;j++){
          const to=j===steps?b:a.map((value,k)=>value+(b[k]-value)*j/steps);
          append('line',[from,to],kind,widthM,minScale);from=to;
        }
      }
    },
    light(point,kind,minScale=0,gain=1){append('light',[point],kind,0,minScale,clamp(gain,0,1));}
  };
  build(builder,source);
  const y=(box[1]+box[4])*.5;
  return {golden,vertices,primitives,box,unitsPerM:Math.cosh(y*radians)/111319.491};
}
const bridgeMaterials={
  golden:{
    tower:[[197,84,54],[65,41,37]], brace:[[170,78,51],[67,43,38]],
    cable:[[195,111,76],[125,79,60]], hanger:[[165,111,86],[85,70,62]],
    truss:[[161,79,59],[77,47,41]], rail:[[185,100,74],[94,66,55]],
    deckSide:[[143,73,55],[74,46,40]], anchor:[[128,119,109],[66,65,64]],
    pier:[[124,113,105],[60,62,64]],deck:[[79,76,73],[53,51,49]],road:[[117,112,106],[83,75,66]]
  },
  bay:{
    tower:[[175,185,184],[78,91,100]],brace:[[144,156,155],[65,77,85]],
    cable:[[195,201,198],[118,133,140]],hanger:[[158,172,171],[85,99,108]],
    truss:[[129,144,147],[66,80,91]],rail:[[152,165,166],[82,95,102]],
    deckSide:[[123,135,138],[64,73,80]],anchor:[[132,133,130],[62,68,72]],
    pier:[[134,139,135],[60,67,72]],deck:[[78,85,86],[48,55,61]],road:[[120,128,127],[84,89,88]]
  }
};
const bridgeLightColors={roadLight:[249,198,125],cableLight:[249,225,187],redLight:[246,78,65],
  towerLight:[244,169,94],artLight:[216,231,240]};
const bridgeLightSprites=new Map();
function bridgeLightSprite(kind){
  if(bridgeLightSprites.has(kind))return bridgeLightSprites.get(kind);
  const size=24, el=document.createElement('canvas');el.width=size;el.height=size;
  const c=el.getContext('2d'),g=c.createRadialGradient(12,12,0,12,12,12);
  const rgb=(bridgeLightColors[kind]||bridgeLightColors.cableLight).join(',');
  for(const [at,a] of [[0,1],[.22,.99],[.35,.35],[.6,.11],[1,0]])g.addColorStop(at,'rgba('+rgb+','+a+')');
  c.fillStyle=g;c.fillRect(0,0,size,size);bridgeLightSprites.set(kind,el);
  return el;
}
function paintBridges(ctx,camera,width,height,scale) {
  if(scale<180)return;
  getBayBridgeModel(0);
  getBayBridgeModel(1);
  const pitch=(camera?.pitch||0)*radians,yaw=(camera?.yaw||0)*radians;
  const sp=Math.sin(pitch),cp=Math.cos(pitch),sy=Math.sin(yaw),cy=Math.cos(yaw);
  const midY=camera?.groundCenterY??height/2,clip=camera?.clipDepth??Infinity;
  const hasTerrain=camera&&showTerrain&&camera.pitch>=30,day=sceneLight;
  function outside(box){
    const xMid=(box[0]+box[3])*.5,nMid=(box[1]+box[4])*.5,uMid=(box[2]+box[5])*.5;
    const dx=(xMid-centerX)*scale,dn=(nMid-centerY)*scale;
    const x=width/2+cy*dx-sy*dn,forward=sy*dx+cy*dn,y=midY-cp*forward-sp*uMid*scale;
    const hx=(box[3]-box[0])*.5*scale,hn=(box[4]-box[1])*.5*scale,hz=(box[5]-box[2])*.5*scale;
    const hxScreen=Math.abs(cy)*hx+Math.abs(sy)*hn+8,hForward=Math.abs(sy)*hx+Math.abs(cy)*hn;
    const hyScreen=cp*hForward+sp*hz+8;
    return x+hxScreen<0||x-hxScreen>width||y+hyScreen<0||y-hyScreen>height||Math.abs(forward)>clip+hForward;
  }
  function interpolate(a,b,t){
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,f:a.f+(b.f-a.f)*t};
  }
  function clipHalfPlane(points,limit,forward,type) {
    const keep=v=>forward*v.f<=limit, result=[];
    if(points.length<2)return keep(points[0])?points:[];
    if(type==='line'){
      const [a,b]=points,ak=keep(a),bk=keep(b);
      if(ak===bk)return ak?points:[];
      const edge=interpolate(a,b,(limit/forward-a.f)/(b.f-a.f));
      return ak?[a,edge]:[edge,b];
    }
    for(let j=0;j<points.length;j++){
      const a=points[(j+points.length-1)%points.length],b=points[j],ak=keep(a),bk=keep(b);
      if(ak!==bk)result.push(interpolate(a,b,(limit/forward-a.f)/(b.f-a.f)));
      if(bk)result.push(b);
    }
    return result;
  }
  const hidden=v=>v.hidden??Boolean(landformOccluded(v.x,v.y,v.f));
  function hillBoundary(a,b,aHidden){
    let lo=0,hi=1;
    for(let i=0;i<7;i++){
      const t=(lo+hi)*.5;if(hidden(interpolate(a,b,t))===aHidden)lo=t;else hi=t;
    }
    return interpolate(a,b,(lo+hi)*.5);
  }
  function clipHills(points,type){
    const hiddenCount=points.reduce((n,p)=>n+Number(hidden(p)),0);
    if(!hiddenCount)return points;
    if(hiddenCount===points.length)return [];
    if(type==='line'){
      const [a,b]=points,ah=hidden(a),edge=hillBoundary(a,b,ah);
      return ah?[edge,b]:[a,edge];
    }
    const out=[];
    for(let j=0;j<points.length;j++){
      const a=points[(j+points.length-1)%points.length],b=points[j],ah=hidden(a),bh=hidden(b);
      if(ah!==bh)out.push(hillBoundary(a,b,ah));
      if(!bh)out.push(b);
    }
    return out;
  }
  // Keep cable fronts, deck edges, tower faces and individual lamps in one
  // back-to-front pass. A foreground tower can hide the cable on its far side.
  const visible=[];
  for(const model of bayBridgeModels){
    if(outside(model.box))continue;
    for(const p of model.vertices){
      const east=(p.lon-centerX)*scale,north=(p.north-centerY)*scale,up=p.up*scale;
      p.f=sy*east+cy*north;p.x=width/2+cy*east-sy*north;p.y=midY-cp*p.f-sp*up;
      p.d=p.f*sp-up*cp;p.hidden=Boolean(hasTerrain&&landformOccluded(p.x,p.y,p.f));
    }
    const coarse=scale<1500,pxPerM=scale*model.unitsPerM;
    const materials=model.golden?bridgeMaterials.golden:bridgeMaterials.bay;
    for(const item of model.primitives){
      const {kind,type}=item;
      if(scale<item.minScale || (type==='light' && (!nightLights || nightIntensity<=0)))continue;
      if(coarse && kind!=='deck' && kind!=='road' && kind!=='deckSide')continue;
      let points=item.ids.map(i=>model.vertices[i]);
      let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity,f0=Infinity,f1=-Infinity,depth=0;
      for(const p of points){
        left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);
        f0=Math.min(f0,p.f);f1=Math.max(f1,p.f);depth+=p.d;
      }
      if(left>width+6 || right< -6 || top>height+6 || bottom< -6 || f0>clip || f1<-clip)continue;
      depth/=points.length;
      if(f1>clip)points=clipHalfPlane(points,clip,1,type);
      if(points.length && f0<-clip)points=clipHalfPlane(points,clip,-1,type);
      if(points.length&&hasTerrain)points=clipHills(points,type);
      if(points.length<(type==='face'?3:type==='line'?2:1))continue;
      // Coincident structural lines and lamps belong on top of their host face.
      depth-=type==='light'?.4:type==='line'?.15:0;
      visible.push({item,model,materials,points,depth,pxPerM});
    }
  }
  if(!visible.length)return;
  visible.sort((a,b)=>b.depth-a.depth);
  orbitBridgeBatch=visible;
  const commonAlpha=ctx.globalAlpha;
  ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
  for(const {item,model,materials,points,pxPerM} of visible){
    const {type,kind}=item,first=points[0];
    if(type==='light'){
      const r=kind==='redLight'?2.7:kind==='artLight'?1.6:kind==='towerLight'?2.4:1.9;
      const size=clamp(r*(.74+Math.sqrt(pxPerM)*.84),1.1,4.6);
      ctx.globalAlpha=commonAlpha*Math.pow(nightIntensity,.65)*item.gain*(kind==='artLight'?.80:1);
      ctx.drawImage(bridgeLightSprite(kind),first.x-size,first.y-size,size*2,size*2);continue;
    }
    ctx.globalAlpha=commonAlpha;
    const table=materials[kind]||materials.truss,rgb=table[nightLights?1:0];
    const isTower=kind==='tower'||kind==='brace';
    const incidence=Math.max(0,item.e*day.east+item.n*day.north+Math.abs(item.u)*day.up);
    const shade=type==='line'?1:nightLights?.82+.12*Math.abs(item.e)+.17*Math.abs(item.u)
      :.74+.16*day.ambient+.51*day.direct*incidence;
    let red=rgb[0]*shade,green=rgb[1]*shade,blue=rgb[2]*shade;
    if(nightLights && isTower){
      // The Golden Gate floodlights wash the steel from roadway height. The
      // crown receives a little spill, while the upper shafts remain darker.
      const aboveDeck=(item.altitude-(model.golden?77:60))/(model.golden?90:115);
      const wash=.20+.80*Math.exp(-aboveDeck*aboveDeck);
      const flood=Math.pow(nightIntensity,.7)*(.69+.31*Math.abs(item.e))*wash;
      red+=flood*(model.golden?218:65);green+=flood*(model.golden?88:67);blue+=flood*(model.golden?38:72);
    }
    const color='rgb('+Math.round(red)+','+Math.round(green)+','+Math.round(blue)+')';
    ctx.beginPath();ctx.moveTo(first.x,first.y);
    for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
    if(type==='face'){
      ctx.closePath();ctx.fillStyle=color;ctx.fill();
      // Cover subpixel cracks where adjacent deck segments meet.
      if(kind==='deck'||kind==='deckSide'||kind==='tower'){
        ctx.lineWidth=scale<1500 && kind==='deck'?.72:.32;ctx.strokeStyle=color;ctx.stroke();
      }
    }else{
      const thin=kind==='hanger'||kind==='truss'||kind==='rail';
      ctx.lineWidth=clamp(item.widthM*pxPerM,thin?.46:kind==='cable'?.85:.72,14);
      ctx.strokeStyle=color;ctx.stroke();
    }
  }
  ctx.restore();
}
