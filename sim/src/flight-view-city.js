// Reuse the Overture overview for the distant skyline and the map's detail
// tiles for streets near the aircraft. All heights and view-space offsets are metres.
const flightCityCells=new WeakMap();
const flightCityOutlines=new WeakMap();
// Use the mapped outline at every distance. Discard vertices whose displacement
// from the projected edge would be subpixel. Cache just three world tolerances.
function flightCityOutline(b,scale){
  const tolerance=scale>.8?.35:scale>.22?1.2:3;
  let levels=flightCityOutlines.get(b);
  if(!levels){levels=new Map();flightCityOutlines.set(b,levels);}
  if(levels.has(tolerance))return levels.get(tolerance);
  const metres=cityStructures.unit/b.m, result=[];
  for(const coords of b.rings){
    const points=[],foot=b.base?null:cityFoundationOffsets(b,coords);
    for(let i=0;i<coords.length;i+=2)points.push([(coords[i]-b.u)*metres,(b.v-coords[i+1])*metres,foot?foot[i/2]:0]);
    if(points.length<6){result.push(points);continue;}
    // Split the closed ring at the farthest point from its first vertex.
    const a=points[0];let split=0,longest=0;
    for(let i=1;i<points.length;i++){
      const d=(points[i][0]-a[0])**2+(points[i][1]-a[1])**2;
      if(d>longest){split=i;longest=d;}
    }
    const kept=[a],last=points.length;
    function simplify(first,end){
      const [x,y]=points[first],[tx,ty]=points[end%last],dx=tx-x,dy=ty-y;
      const length2=dx*dx+dy*dy || 1;
      let largest=tolerance*tolerance,at=0;
      for(let i=first+1;i<end;i++){
        const px=points[i][0]-x,py=points[i][1]-y,t=clamp((px*dx+py*dy)/length2,0,1);
        const error=(px-dx*t)**2+(py-dy*t)**2;
        if(error>largest){largest=error;at=i;}
      }
      if(at){simplify(first,at);kept.push(points[at]);simplify(at,end);}
    }
    simplify(0,split);kept.push(points[split]);simplify(split,last);
    result.push(kept.length>=3?kept:points);
  }
  levels.set(tolerance,result);
  return result;
}

function subdivideFlightCity(group){
  let cells=flightCityCells.get(group);
  if(cells)return cells;
  const bins=new Map(),unit=cityStructures.unit,grid=512;
  for(const b of group.records){
    const i=Math.floor(b.u/grid),j=Math.floor(b.v/grid),key=j*8+i;
    let cell=bins.get(key);
    if(!cell){
      cell={lon:group.x0+(i+.5)*grid*unit,n:group.n0-(j+.5)*grid*unit,records:[],extraRadius:0};
      bins.set(key,cell);
    }
    cell.records.push(b);
    cell.extraRadius=Math.max(cell.extraRadius,b.radius);
  }
  cells=[...bins.values()];
  for(const cell of cells)cell.records.sort((a,b)=>b.score-a.score);
  flightCityCells.set(group,cells);
  return cells;
}

function collectFlightCityBuildings(scene,camera,W,H){
  if(!showBuildings || !withinDetailedGeography(camera.lon,camera.lat))return;
  const city=cityStructures,degree=111319.49079327358*Math.cos(camera.lat*radians);
  const eye=camera.alt*.3048,angle=camera.heading*radians,tilt=camera.pitch*radians;
  const sh=Math.sin(angle),ch=Math.cos(angle),sp=Math.sin(tilt),cp=Math.cos(tilt);
  const eyeN=merc(camera.lat),horizontal=W/(2*camera.focal),vertical=H/(2*camera.focal);
  const far=46000,tiles=[],visible=[];
  // The horizontal test includes the tilt of the eye and the height of terrain.
  function inCone(side,forward,pad){
    return forward+pad> -eye*Math.abs(sp) && forward-pad<far &&
      Math.abs(side)<(Math.max(0,forward)*cp+(eye+1800)*Math.abs(sp))*horizontal+pad*(1+horizontal);
  }
  for(const tile of city.tiles.values()){
    const east=(tile.x-camera.lon)*degree,north=(tile.n-eyeN)*degree;
    const forward=east*sh+north*ch,side=east*ch-north*sh;
    if(inCone(side,forward,city.step*degree*.73))tiles.push({tile,distance:Math.hypot(east,north)});
  }
  const detail=tiles.filter(t=>Math.hypot(t.distance,eye)<6500).sort((a,b)=>a.distance-b.distance).slice(0,6);
  city.load(detail.map(entry=>entry.tile));
  const wanted=new Set(detail.map(entry=>entry.tile.key));
  for(const {tile} of tiles){
    const groups=(wanted.has(tile.key)&&city.detail.get(tile.key))||city.overview.get(tile.key);
    if(!groups)continue;
    for(const group of groups){
      for(const cell of subdivideFlightCity(group)){
        const cellE=(cell.lon-camera.lon)*degree,cellN=(cell.n-eyeN)*degree;
        const cellF=sh*cellE+ch*cellN,pad=(city.unit*365+cell.extraRadius)*degree;
        if(!inCone(ch*cellE-sh*cellN,cellF,pad))continue;
        const nearDepth=Math.max(1,cp*cellF-pad-(eye+1800)*Math.abs(sp));
        for(const b of cell.records){
          if(b.score*degree*camera.focal/nearDepth<1.6)break;
          if(showBridges && b.onBridge)continue;
          const east=(b.l-camera.lon)*degree,north=(b.n-eyeN)*degree;
          const forward=east*sh+north*ch,across=east*ch-north*sh;
          const rise=(showTerrain?b.ground:0)+b.base-eye;
          const z=cp*forward+sp*rise,y=cp*rise-sp*forward;
          const radius=b.radius/b.m;
          const pad=radius+b.h;
          if(z+pad<camera.near || z-pad>far || Math.abs(across)>z*horizontal+pad*(1+horizontal) ||
            y>z*vertical+pad*(1+vertical) || y+b.h< -z*vertical-pad*(1+vertical))continue;
          const scale=camera.focal/Math.max(1,z),rank=b.score/b.m*scale;
          if(rank<1.6)continue;
          const topZ=z+b.h*sp;
          if(topZ>camera.near && flightViewTerrainOccluded(W/2+across*camera.focal/topZ,
            H/2-(y+b.h*cp)*camera.focal/topZ,topZ))continue;
          visible.push({b,east,north,rank,scale});
        }
      }
    }
  }
  const budget=clamp(Math.round(W*H/1800),130,370);
  if(visible.length>budget){visible.sort((a,b)=>b.rank-a.rank);visible.length=budget;}
  const light=cityLight(time,camera.lon,camera.lat),night=nightLights;
  for(const item of visible)collectBuilding(item);

  function collectBuilding({b,east,north,scale}){
    const lat=Math.atan(Math.sinh(b.n*radians))/radians;
    const base=camera.toView(b.l,lat,((showTerrain?b.ground:0)+b.base)/.3048);
    const roofRise=(b.style&6)?Math.min(b.h,b.roof):0;
    const eaves=b.h-roofRise,roofRings=[],crownRings=[];
    const tint=(Math.round(b.u*3+b.v*7)%19)-9,glass=b.style&1;
    const sunny=!night && flightSceneryGpu.active;
    // The shared aerial perspective replaces the local distance tint.
    const haze=sunny?0:clamp(base.z/55000,0,.6);
    function paint(level,blue=0){
      const fog=night?[54,67,81]:[148,168,173];
      const v=level+tint*(sunny?2:1);
      if(sunny)return 'rgb('+[v+3,v+blue*.5,v-6+blue*2].map(x=>clamp(Math.round(x),0,255)).join(',')+')';
      const g=v+3+blue,bl=v+4+blue*2;
      return 'rgb('+Math.round(v+(fog[0]-v)*haze)+','+Math.round(g+(fog[1]-g)*haze)+','+Math.round(bl+(fog[2]-bl)*haze)+')';
    }
    const roof=paint(night?34:sunny?152+34*light.direct:126+32*light.direct,glass?4:1);
    function vertex(x,n,h){
      const f=x*sh+n*ch;
      return {x:base.x+x*ch-n*sh,y:base.y+h*cp-f*sp,z:base.z+h*sp+f*cp};
    }
    if(b.sutro){
      for(const part of b.sutro){
        if(part.fine && scale<.8)continue;
        scene.line(vertex(...part.a),vertex(...part.c),sutroPaint(part.orange,night),
          Math.max(part.fine?.32:.72,scale*part.width));
      }
      return;
    }
    const windows=night && nightIntensity>0 && b.h*scale>12 && b.size/b.m*scale>7;
    if(windows && b.radiance===undefined)b.radiance=nightRadiance(b.l,lat);
    for(const offsets of flightCityOutline(b,scale)){
      const count=offsets.length;
      if(count<3)continue;
      const low=[],high=[],crown=[];
      for(let j=0;j<count;j++){
        const [x,n,foot]=offsets[j];
        low.push(vertex(x,n,showTerrain?foot:0));high.push(vertex(x,n,eaves));
        if(roofRise)crown.push(vertex(x*(b.style&2?.025:.52),n*(b.style&2?.025:.52),b.h));
      }
      for(let j=0,k=count-1;j<count;k=j++){
        const [ax,an]=offsets[k],[bx,bn]=offsets[j],nx=an-bn,nn=bx-ax;
        if(roofRise){
          scene.face([high[k],high[j],crown[j],crown[k]],paint(night?38:119+(nx*.5+nn*.3>0?15:0),4));
        }
        if(eaves*scale<.65 || nx*(east+ax)+nn*(north+an)>=0)continue;
        const len=Math.hypot(nx,nn)||1;
        const lit=clamp((nx*light.east+nn*light.north)/len,0,1);
        scene.face([low[k],low[j],high[j],high[k]],paint(night?23+7*lit:sunny?96+118*light.direct*lit+(glass?-8:10):78+65*light.direct*lit+(glass?1:8),glass?8:b.style&8?-4:1));
        if(!night && eaves*scale>23 && len*scale>8 && b.h>33){
          const rows=Math.min(6,Math.floor(eaves*scale/8));
          for(let r=1;r<=rows;r++){
            const h=eaves*r/(rows+1);
            scene.line(vertex(ax,an,h),vertex(bx,bn,h),'rgba(52,73,82,.38)',.7,.08);
          }
        }else if(windows && b.radiance>.02 && len*scale>4){
          const rows=Math.min(5,Math.floor(eaves/5),Math.floor(eaves*scale/4));
          for(let r=0;r<rows;r++){
            const seed=(Math.round(b.u+b.v)+j*7+r*11)%17;
            if(seed>7+b.radiance*7)continue;
            const h=eaves*(r+.5)/rows,t=.12+seed%4*.12,span=.18+seed%3*.045;
            scene.line(vertex(ax+(bx-ax)*t,an+(bn-an)*t,h),
              vertex(ax+(bx-ax)*(t+span),an+(bn-an)*(t+span),h),
              'rgba(229,201,146,'+(.18+.62*b.radiance)*nightIntensity+')',clamp(scale*.9,.62,1.8),.08);
          }
        }
      }
      roofRings.push(high);if(roofRise)crownRings.push(crown);
    }
    if(roofRings.length && eye>(showTerrain?b.ground:0)+b.base+b.h)
      scene.polygon(roofRise?crownRings:roofRings,roof);
  }
}
