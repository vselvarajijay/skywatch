// Shared map/cockpit geometry in WGS84 lon/lat and metres above the Dulles apron.
// FAA/OSM supply footprints. Architectural profiles and ordinary building heights
// are representative. MWAA documents the landmark dimensions:
// https://www.flydulles.com/about-airport/history
// https://www.mwaa.com/business/d2-projects-airport-traffic-control-tower
const iadStructureCache=new WeakMap();
const iadMetresLon=86674,iadMetresLat=111130;

function iadStructureGroups(layout){
  if(iadStructureCache.has(layout))return iadStructureCache.get(layout);
  const groups=[];
  let group;
  function begin(id){group={id,faces:[],west:Infinity,east:-Infinity,south:Infinity,north:-Infinity,height:0};groups.push(group);}
  function face(vertices,color,detail=false){
    if(vertices.length<3)return;
    let lon=0,lat=0,height=0;
    for(const [x,y,h] of vertices){
      group.west=Math.min(group.west,x);group.east=Math.max(group.east,x);
      group.south=Math.min(group.south,y);group.north=Math.max(group.north,y);
      group.height=Math.max(group.height,h);lon+=x;lat+=y;height+=h;
    }
    const n=vertices.length;
    group.faces.push({vertices,color,detail,center:[lon/n,lat/n,height/n]});
  }
  function local(lon,lat,east,north,h){return [lon+east/iadMetresLon,lat+north/iadMetresLat,h];}
  function clipAxis(ring,value,axis,sign){
    const result=[];
    for(let i=0;i<ring.length;i++){
      const a=ring[(i+ring.length-1)%ring.length],b=ring[i];
      const insideA=sign*(a[axis]-value)>=0,insideB=sign*(b[axis]-value)>=0;
      if(insideA!==insideB){
        const t=(value-a[axis])/(b[axis]-a[axis]);
        result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
      }
      if(insideB)result.push(b);
    }
    return result;
  }
  // Slice long concourse roofs so apron-side towers and bridge rotundas sort
  // independently from a terminal stretching more than one kilometre.
  function footprint(f){
    const terminal=f.kind==='terminal',h=f.id==='main'?5.8:f.heightM || 7;
    const ring=f.rings[0].slice(0,-1);
    const roofs={main:'#536065',ab:'#647176',cd:'#535f64',e:'#718087'};
    const roof=roofs[f.id] || '#414d51';
    if(terminal){
      const west=Math.min(...ring.map(p=>p[0])),east=Math.max(...ring.map(p=>p[0]));
      const step=f.id==='main'?.000145:.00058;
      for(let lon=west;lon<east;lon+=step){
        const strip=clipAxis(clipAxis(ring,lon,0,1),lon+step,0,-1);
        if(f.id==='main'){
          // Replace the part beneath the suspended roof. A second hidden roof
          // here can paint through it when viewed almost horizontally.
          const left=-77.447795-189/iadMetresLon,right=-77.447795+189/iadMetresLon;
          const core=clipAxis(clipAxis(strip,left,0,1),right,0,-1);
          const mid=38.952755-(lon+step/2+77.447795)*iadMetresLon*.0105/iadMetresLat;
          const rims=[clipAxis(strip,left,0,-1),clipAxis(strip,right,0,1),
            clipAxis(core,mid-32/iadMetresLat,1,-1),clipAxis(core,mid+32/iadMetresLat,1,1)];
          for(const part of rims)face(part.map(([x,y])=>[x,y,h]),roof);
        }else face(strip.map(([x,y])=>[x,y,h]),roof);
      }
    }else face(ring.map(([x,y])=>[x,y,h]),roof);
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      const shade=b[0]-a[0]>(b[1]-a[1])*.7;
      const wall=terminal?(shade?'#43565b':'#324449'):(shade?'#354448':'#2a383d');
      const panel=(z0,z1,color)=>face([[...a,z0],[...b,z0],[...b,z1],[...a,z1]],color);
      if(terminal){
        panel(0,h*.40,wall);
        panel(h*.40,h*.78,shade?'#60808a':'#425f6c');
        panel(h*.78,h,wall);
      }else panel(0,h,wall);
    }
  }
  function saarinen(){
    // 1,240 ft × approximately 200 ft. The north piers reach 65 ft and the
    // south piers 43 ft. Both rows lean away from their suspended roof.
    const pos=(x,y,z)=>local(-77.447795,38.952755,x,y-x*.0105,z);
    const height=t=>13.1+6.7*t-26*t*(1-t);
    const pel=(x,t)=>pos(x,64*(t-.5),height(t));
    const bays=31,length=378;
    const palette=['#718382','#768886','#7c8c8b','#849190','#8a9693','#949e98','#a0a79e','#a9afa4'];
    for(let bay=0;bay<bays;bay++){
      const x0=length*(bay/bays-.5),x1=x0+length/bays;
      for(let j=0;j<8;j++){
        const u=j/8,v=(j+1)/8;
        face([pel(x0,u),pel(x1,u),pel(x1,v),pel(x0,v)],palette[j]);
        if(bay===0 || bay===bays-1){
          const x=bay===0?x0:x1;
          face([pos(x,64*(u-.5),6),pos(x,64*(v-.5),6),pel(x,v),pel(x,u)],'#415d69');
        }
      }
      for(const side of [-1,1]){
        const upper=height(side<0?0:1),y=side*30.6;
        face([pos(x0,y,5.8),pos(x1,y,5.8),pos(x1,side*31.4,upper-.6),pos(x0,side*31.4,upper-.6)],
          bay%3===0?'#517480':'#466774');
        face([pos(x0,side*32,upper-.75),pos(x1,side*32,upper-.75),
          pos(x1,side*32,upper),pos(x0,side*32,upper)],'#a5b0a7');
      }
    }
    for(let bay=0;bay<=bays;bay++){
      const x=length*(bay/bays-.5);
      for(const side of [-1,1]){
        const upper=height(side<0?0:1),base=side*26.8,top=side*33.4;
        face([pos(x-.61,base,3.6),pos(x+.61,base,3.6),pos(x+.54,top,upper+1.2),pos(x-.54,top,upper+1.2)],'#c1c2b2',true);
        face([pos(x+.61,base,3.6),pos(x+.66,base-1.3*side,3.6),
          pos(x+.55,top-1.1*side,upper+.6),pos(x+.54,top,upper+1.2)],'#7e8981',true);
      }
    }
  }
  function tower(landmark){
    const {id,lon,lat}=landmark;
    // The 2007 tower reaches 99 m, including its rooftop equipment. Original
    // Saarinen cab reaches 59 m; the lower midfield ramp tower has an estimated height.
    const profile=id==='tower'
      ? [[0,8],[5,8],[5,4.3],[78,4.3],[82,5.7],[88,5.8],[89.5,5.9],[93.8,6.5],[95,6.7],[96.1,5.2],[96.1,1.3],[99,1.3]]
      : id==='historic-tower'
        ? [[0,5.8],[11,5.8],[12,3.2],[41,3.2],[45,4.1],[47,7.1],[48.6,7.2],[53.0,7.7],[54.5,7.8],[56.4,5.9],[57.6,2.2],[58.8,1.2]]
        : [[0,3.8],[12,3.8],[13,3.0],[23,3.0],[25,4.5],[26,4.7],[29,5.2],[30,5.3]];
    const glass=id==='ramp-tower'?5:6;
    const count=id==='historic-tower'?16:8;
    function ring(z,r){return Array.from({length:count},(_,j)=>{
      const a=(j+.5)*2*Math.PI/count;
      return local(lon,lat,r*Math.cos(a),r*Math.sin(a),z);
    });}
    let prev=ring(...profile[0]);
    for(let k=1;k<profile.length;k++){
      const next=ring(...profile[k]);
      for(let j=0;j<count;j++){
        const n=(j+1)%count,lit=j<count/2;
        const color=k===glass+1?(lit?'#92bfcb':'#466674'):k===glass || k===glass+2?'#434e54':
          (lit?'#a5a9a0':'#727e7f');
        face([prev[j],prev[n],next[n],next[j]],color);
      }
      prev=next;
    }
    face(prev,'#a1aaa4');
  }
  function jetway(path){
    // Measured centreline, representative 3 m enclosure and apron clearance.
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],dx=(b[0]-a[0])*iadMetresLon,dy=(b[1]-a[1])*iadMetresLat;
      const length=Math.hypot(dx,dy);
      if(length<.25)continue;
      const off=(q,side,z)=>local(...q,-dy*1.55*side/length,dx*1.55*side/length,z);
      face([off(a,-1,6.3),off(a,1,6.3),off(b,1,6.3),off(b,-1,6.3)],'#89938e');
      for(const s of [-1,1])face([off(a,s,3.3),off(b,s,3.3),off(b,s,6.3),off(a,s,6.3)],s===1?'#657679':'#506469');
    }
  }
  for(const feature of layout.features){
    if(feature.kind!=='terminal' && feature.kind!=='building')continue;
    begin(feature.id || 'building');footprint(feature);
    if(feature.id==='main')saarinen();
  }
  for(const landmark of layout.landmarks){
    if(!['tower','historic-tower','ramp-tower'].includes(landmark.id))continue;
    begin(landmark.id);tower(landmark);
  }
  for(const bridge of layout.jetways || []){begin('jetway');jetway(bridge.path);}
  for(const g of groups){
    g.lon=(g.west+g.east)/2;g.lat=(g.north+g.south)/2;
    g.radius=Math.hypot((g.east-g.west)*iadMetresLon,(g.north-g.south)*iadMetresLat)/2;
  }
  iadStructureCache.set(layout,groups);
  return groups;
}

function collectIadStructures(emitFace,layout,acceptGroup=null,detail=true){
  for(const g of iadStructureGroups(layout)){
    if(acceptGroup && !acceptGroup(g))continue;
    for(const f of g.faces)if(detail || !f.detail)emitFace(f.vertices,f.color);
  }
}

function paintIadStructures(ctx,layout,project){
  const ppm=project.pixelsPerMetre ?? 1;
  const surfaces=[];
  for(const g of iadStructureGroups(layout)){
    const [x,y]=project(g.lon,g.lat,0);
    const margin=(g.radius+g.height)*ppm+3;
    if(x+margin<0 || y+margin<0 || x-margin>project.width || y-margin>project.height)continue;
    if(project.withinDepth && !project.withinDepth(g.lon,g.lat) &&
        !project.withinDepth(g.east,g.north) && !project.withinDepth(g.west,g.south))continue;
    if(g.id==='jetway' && ppm<.15)continue;
    for(const f of g.faces){
      if(f.detail && ppm<.44)continue;
      surfaces.push({face:f,depth:project.depth?.(...f.center) ?? 0});
    }
  }
  surfaces.sort((a,b)=>b.depth-a.depth);
  ctx.save();ctx.lineWidth=.48;ctx.lineJoin='round';
  for(const {face} of surfaces){
    ctx.beginPath();
    for(let i=0;i<face.vertices.length;i++){
      const [x,y]=project(...face.vertices[i]);if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.closePath();ctx.fillStyle=ctx.strokeStyle=face.color;ctx.fill();ctx.stroke();
  }
  ctx.restore();
}
