// Airport volumes are measured above the airfield surface; all camera vertices
// below use absolute feet MSL, then east/north/up metres in the shared scene.
const flightAirportVolumes=new Map();
for(const [field,group] of buildingGroups){
  const volumes=flightAirportVolumes.get(field)??[];
  for(const building of group){
    const cos=Math.cos(building.cy*radians);
    const radius=building.radius*111319.49*cos;
    const rings=building.rings.filter(ring=>ring.length>2).map((points,index)=>{
      // Remove the repeated closing point; each vertex is transformed once
      // at the base and once at the roof, including on multi-ring garages.
      const last=points.at(-1),first=points[0];
      const ring=last[0]===first[0] && last[1]===first[1]?points.slice(0,-1):points;
      let area=0;
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        area+=(ring[j][0]-first[0])*(ring[i][1]-first[1])-(ring[i][0]-first[0])*(ring[j][1]-first[1]);
      }
      return {ring,outward:(index===0?1:-1)*Math.sign(area)};
    });
    volumes.push({building,rings,radius});
  }
  flightAirportVolumes.set(field,volumes);
}

function flightAirportFacade(scene,a,b,c,d,kind,levels,facadeLight,wallPixels,focal){
  const night=nightLights;
  const terminal=kind==='terminal',garage=kind==='parking',bridge=kind==='jetBridge';
  const wall=night?(terminal?(facadeLight?'#43565c':'#35444c'):(facadeLight?'#3d4950':'#2f3c43')):
    terminal?(facadeLight?'#9ca8a6':'#71868c'):garage?(facadeLight?'#95948b':'#757c7b'):
    bridge?(facadeLight?'#b0b7b4':'#829395'):(facadeLight?'#979d99':'#74817f');
  if((!terminal && !garage && !bridge) || wallPixels<8){
    scene.face([a,b,c,d],wall);return;
  }
  const bands=garage?clamp(levels||4,2,8):1;
  const glass=garage?(night?'#222d33':'#465051'):(night?
    (nightIntensity>.15?'#ae9672':'#5a6464'):(facadeLight?'#5b7982':'#3f5a67'));
  // Split each visible façade into adjoining surfaces so glazing and open
  // garage decks sort properly across nearby terminals and boarding bridges.
  const at=(base,top,t)=>({x:base.x+(top.x-base.x)*t,y:base.y+(top.y-base.y)*t,z:base.z+(top.z-base.z)*t});
  let left=a,right=b;
  for(let level=0;level<bands;level++){
    const bottom=garage?(level+.24)/bands:.43,top=garage?(level+.72)/bands:.76;
    const lowL=at(a,d,bottom),lowR=at(b,c,bottom),upL=at(a,d,top),upR=at(b,c,top);
    scene.face([left,right,lowR,lowL],wall);
    scene.face([lowL,lowR,upR,upL],glass);
    if(terminal && wallPixels>18 && a.z>1 && b.z>1){
      const spanPx=Math.abs(a.x/a.z-b.x/b.z)*focal;
      // Approximate mullions establish the window scale at taxi distance.
      const count=Math.min(28,Math.floor(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)/4.8),Math.floor(spanPx/5));
      const depth=(lowL.z+lowR.z+upL.z+upR.z)/4;
      for(let i=1;i<count;i++){
        const lo=at(lowL,lowR,i/count),hi=at(upL,upR,i/count);
        scene.line(lo,hi,night?'#46565a':'#9ca9a7',clamp(wallPixels*.012,.6,1.45),(lo.z+hi.z)*.5-depth+.03);
      }
    }
    left=upL;right=upR;
  }
  scene.face([left,right,c,d],wall);
}

function addFlightAirportVolume(scene,camera,W,H,entry,feet){
  const {building:b,radius,rings}=entry;
  const lower=feet+b.base/.3048,upper=feet+b.height/.3048;
  const mid=camera.toView(b.cx,b.cy,(lower+upper)*.5);
  const reach=radius+(b.height-b.base)*.5;
  if(mid.z+reach<camera.near || mid.z-reach>23500)return;
  const front=Math.max(0,mid.z)+reach;
  if(Math.abs(mid.x)>front*W/(2*camera.focal)+reach || Math.abs(mid.y)>front*H/(2*camera.focal)+reach)return;
  const scale=camera.focal/Math.max(mid.z,1);
  if(radius*scale<.95 || b.kind==='jetBridge' && (b.height-b.base)*scale<.7)return;

  const isAbove=camera.alt>upper,isBelow=b.base>0 && camera.alt<lower;
  const caps=[];
  const wallPixels=scale*(b.height-b.base),cos=Math.cos(b.cy*radians);
  for(const {ring,outward} of rings){
    const floor=ring.map(([lon,lat])=>camera.toView(lon,lat,lower));
    const roof=ring.map(([lon,lat])=>camera.toView(lon,lat,upper));
    if(isAbove)caps.push(roof);
    else if(isBelow)caps.push(floor);
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const dx=ring[i][0]-ring[j][0],dy=ring[i][1]-ring[j][1];
      const cross=dx*(camera.lat-ring[j][1])-dy*(camera.lon-ring[j][0]);
      if(cross*outward>=0)continue;
      const wallLight=outward*(dx*cos+dy*.55)>0;
      flightAirportFacade(scene,floor[j],floor[i],roof[i],roof[j],b.kind,b.levels,wallLight,wallPixels,camera.focal);
    }
  }
  if(!caps.length)return;
  const roof=nightLights?(b.kind==='jetBridge'?'#687d85':b.kind==='terminal'?'#53616a':'#424d55'):
    b.kind==='terminal'?'#b4bcb7':b.kind==='jetBridge'?'#b3bdbb':b.kind==='parking'?'#969a96':'#a1a9a5';
  scene.polygon(caps,isBelow?'#4d585e':roof);
}

// Merge adjoining tower panels for the distant LOD while preserving the roof,
// curved shaft, cab and illuminated ribbon from the detailed map model.
const flightTowerCoarse=(()=>{
  const groups=[];
  const same=(a,b)=>Math.abs(a[0]-b[0])<1e-9 && Math.abs(a[1]-b[1])<1e-9 && Math.abs(a[2]-b[2])<1e-5;
  let group=null;
  for(const face of sfoTowerModel.faces){
    if(face.finish==='transom')continue;
    const v=face.vertices,canJoin=face.angle!==null && v.length===4;
    if(group && canJoin && group.length<5 && group.material.finish===face.finish &&
      same(group.vertices[1],v[0]) && same(group.vertices[2],v[3])){
      group.vertices[1]=v[1];group.vertices[2]=v[2];group.length++;
    }else{
      const item={material:face,vertices:v.slice(),length:1};
      groups.push(item);group=canJoin?item:null;
    }
  }
  return groups;
})();
const flightTowerDetail=sfoTowerModel.faces.map(material=>({vertices:material.vertices,material}));

const flightTowerDayPalette=new Map();
let flightTowerDayMinute=-1;
function updateFlightTowerDayPalette(){
  const minute=Math.floor(time/60);
  if(minute===flightTowerDayMinute)return;
  const sun=cityLight(minute*60,data.sfoTower.lon,data.sfoTower.lat);
  for(const face of sfoTowerModel.faces){
    if(face.angle===null){flightTowerDayPalette.set(face,face.material);continue;}
    const color=face.material;
    const rgb=color[0]==='#'?[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)):color.match(/\d+/g).map(Number);
    const dot=sun.east*Math.cos(face.angle)+sun.north*Math.sin(face.angle);
    const intensity=.97+dot*(.17+.30*sun.direct);
    flightTowerDayPalette.set(face,'rgb('+rgb.map(x=>clamp(Math.round(x*intensity),0,255)).join(',')+')');
  }
  flightTowerDayMinute=minute;
}

function addFlightAirportTower(scene,camera,W,H,feet){
  const t=data.sfoTower,center=camera.toView(t.lon,t.lat,feet+t.heightFt*.5),reach=t.heightFt*.3048*.6;
  if(center.z+reach<camera.near || center.z>31000 ||
     Math.abs(center.x)>(Math.max(0,center.z)+reach)*W/(2*camera.focal)+18 ||
     Math.abs(center.y)>(Math.max(0,center.z)+reach)*H/(2*camera.focal)+reach)return;
  const heightPx=t.heightFt*.3048*camera.focal/Math.max(1,center.z);
  if(heightPx<1.6)return;
  if(nightLights)updateTowerNightPalette(nightIntensity);else updateFlightTowerDayPalette();
  const view=p=>camera.toView(p[0],p[1],feet+p[2]);
  const faces=heightPx>=48?flightTowerDetail:flightTowerCoarse;
  for(const {vertices,material} of faces){
    scene.face(vertices.map(view),nightLights?material.nightMaterial:flightTowerDayPalette.get(material));
  }
  if(heightPx>18){
    const width=clamp(heightPx*.009,.55,1.25);
    for(const aerial of sfoTowerModel.aerials)scene.line(view(aerial[0]),view(aerial[1]),'#b6bfc0',width);
  }
}

// The Dulles model carries dark map colors. Light the same surfaces for the
// recorded sun by day and glaze the terminals warmly at night.
const iadGlass=new Set(['#60808a','#425f6c','#517480','#466774','#415d69']);
const iadFlightFaces=new WeakMap();
function iadFlightColor(vertices,color,camera){
  let face=iadFlightFaces.get(vertices);
  if(!face){
    const [a,b,c]=vertices,u=[(b[0]-a[0])*iadMetresLon,(b[1]-a[1])*iadMetresLat,b[2]-a[2]];
    const v=[(c[0]-a[0])*iadMetresLon,(c[1]-a[1])*iadMetresLat,c[2]-a[2]];
    const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],size=Math.hypot(...n)||1;
    const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)),glass=iadGlass.has(color);
    // Compress the map palette toward pale concrete and metal.
    face={normal:n.map(x=>x/size),glass,base:rgb.map((x,i)=>glass?x*.95:x*.42+[128,127,122][i]),night:rgb.map(x=>x*.62)};
    iadFlightFaces.set(vertices,face);
  }
  if(nightLights){
    const warm=face.glass?clamp(nightIntensity*1.25,0,1):0;
    return 'rgb('+face.night.map((x,i)=>Math.round(x+warm*([206,168,108][i]-x))).join(',')+')';
  }
  if(!flightSceneryGpu.active)return color;
  // A visible side always faces the eye, whichever way its outline was wound.
  const [x,y,h]=vertices[0],n=face.normal;
  const toward=(camera.lon-x)*iadMetresLon*n[0]+(camera.lat-y)*iadMetresLat*n[1]+(camera.alt*.3048-iadField.elevation*.3048-h)*n[2];
  const sun=Math.max(0,(n[0]*sceneLight.east+n[1]*sceneLight.north+n[2]*sceneLight.up)*(toward<0?-1:1));
  const light=.76+.13*Math.abs(n[2])+.58*sun;
  return 'rgb('+face.base.map((v,i)=>Math.min(255,Math.round(v*light*[1.02,1,.97][i]))).join(',')+')';
}

function addFlightAirportStructures(scene,camera,W,H,fields){
  if(!showBuildings)return;
  for(const {field,feet,d} of fields){
    if(d>31000)continue;
    if(field.id==='IAD' && iadActive){
      collectIadStructures((vertices,color)=>scene.face(vertices.map(([lon,lat,h])=>
        camera.toView(lon,lat,feet+h/.3048)),iadFlightColor(vertices,color,camera)),iadLayout,group=>{
          const pos=camera.toView(group.lon,group.lat,feet+group.height*1.6);
          return pos.z+group.radius>camera.near && group.radius*camera.focal/Math.max(pos.z,1)>.7 &&
            Math.abs(pos.x)<pos.z*W/(2*camera.focal)+group.radius*2;
        },d<6500);
      continue;
    }
    if(d<24500)for(const b of flightAirportVolumes.get(field.id)??[])addFlightAirportVolume(scene,camera,W,H,b,feet);
    if(field.id!=='SFO')continue;
    addFlightAirportTower(scene,camera,W,H,feet);
    for(const mast of data.sfoMasts.masts){
      const metres=mast.heightM??data.sfoMasts.schematicHeightM;
      const base=camera.toView(mast.lon,mast.lat,feet),top=camera.toView(mast.lon,mast.lat,feet+metres/.3048);
      if(Math.max(base.z,top.z)<camera.near)continue;
      const px=metres*camera.focal/Math.max(1,base.z);
      if(px<1.4)continue;
      const width=clamp(px*.034,.65,2.3);
      if(px>5)scene.line(base,top,'#37444b',width+1.0);
      scene.line(base,top,nightLights?'#91a1aa':'#d4dddc',width,.01);
    }
  }
}
