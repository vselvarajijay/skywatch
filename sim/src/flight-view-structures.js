// The cockpit and chase camera share a perspective pass for above-ground scenery.
// Heights enter through camera.toView. Here all distances, including z, are metres.
let flightStructureScene=null;

function createFlightStructureScene(ctx,camera,width,height){
  const commands=[], near=camera.near, focal=camera.focal, halfW=width/2, halfH=height/2;
  const maxX=width-.001,maxY=height-.001;
  const xSlope=halfW/focal,ySlope=halfH/focal;
  function frustumCode(p){
    return (p.z<near?1:0)|(p.x< -p.z*xSlope?2:0)|(p.x>p.z*xSlope?4:0)|
      (p.y< -p.z*ySlope?8:0)|(p.y>p.z*ySlope?16:0);
  }
  function screen(p){
    const iz=1/p.z;
    return {x:halfW+focal*p.x*iz,y:halfH-focal*p.y*iz,iz};
  }
  function nearEdge(a,b){
    const t=(near-a.z)/(b.z-a.z);
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:near};
  }
  function between(a,b,t){
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,iz:a.iz+(b.iz-a.iz)*t};
  }
  function clipRing(points,inside,intersection){
    const out=[];
    let a=points.at(-1),aIn=inside(a);
    for(const b of points){
      const bIn=inside(b);
      if(aIn!==bIn)out.push(intersection(a,b,aIn));
      if(bIn)out.push(b);
      a=b;aIn=bIn;
    }
    return out;
  }
  // Screen-space clipping preserves inverse depth along a projected edge.
  function screenClip(points,axis,bound,lower){
    return clipRing(points,p=>lower?p[axis]>=bound:p[axis]<=bound,
      (a,b)=>between(a,b,(bound-a[axis])/(b[axis]-a[axis])));
  }
  function inFrontOfTerrain(p){
    return !flightViewTerrainOccluded(p.x,p.y,1/p.iz);
  }
  function hillEdge(a,b,aVisible){
    let lo=0,hi=1;
    for(let i=0;i<6;i++){
      const t=(lo+hi)*.5;
      if(inFrontOfTerrain(between(a,b,t))===aVisible)lo=t;else hi=t;
    }
    return between(a,b,(lo+hi)*.5);
  }
  function projectRing(vertices){
    if(vertices.length<3)return null;
    let common=31,outside=0;
    for(const p of vertices){const code=frustumCode(p);common&=code;outside|=code;}
    if(common)return null;
    const front=outside&1?clipRing(vertices,p=>p.z>=near,nearEdge):vertices;
    if(front.length<3)return null;
    let points=front.map(screen);
    if(outside&2)points=screenClip(points,'x',0,true);
    if(points.length && outside&4)points=screenClip(points,'x',maxX,false);
    if(points.length && outside&16)points=screenClip(points,'y',0,true);
    if(points.length && outside&8)points=screenClip(points,'y',maxY,false);
    if(points.length<3)return null;
    let visible=0;
    for(const p of points)if(inFrontOfTerrain(p))visible++;
    if(!visible)return null;
    if(visible<points.length)points=clipRing(points,inFrontOfTerrain,hillEdge);
    return points.length>=3?points:null;
  }
  function polygon(rings,color,bias=0){
    const paths=[];
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,depth=0,nearest=Infinity,vertices=0;
    for(const ring of rings){
      const path=projectRing(ring);
      if(!path)continue;
      paths.push(path);vertices+=path.length;
      for(const p of path){
        x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);y0=Math.min(y0,p.y);y1=Math.max(y1,p.y);
        const z=1/p.iz;depth+=z;nearest=Math.min(nearest,z);
      }
    }
    if(!paths.length || (x1-x0)*(y1-y0)<.12)return;
    commands.push({kind:'face',paths,color,x0,y0,x1,y1,nearest,depth:depth/vertices-bias});
  }
  function line(a,b,color,lineWidth,bias=0){
    if(frustumCode(a)&frustumCode(b))return;
    if(a.z<near)a=nearEdge(a,b);
    else if(b.z<near)b=nearEdge(b,a);
    let p=screen(a),q=screen(b);
    const dx=q.x-p.x,dy=q.y-p.y;
    let enter=0,leave=1;
    if(dx){const l=-p.x/dx,r=(maxX-p.x)/dx;enter=Math.max(enter,Math.min(l,r));leave=Math.min(leave,Math.max(l,r));}
    if(dy){const t=-p.y/dy,b=(maxY-p.y)/dy;enter=Math.max(enter,Math.min(t,b));leave=Math.min(leave,Math.max(t,b));}
    if(enter>=leave)return;
    const original=p;
    if(enter>0)p=between(original,q,enter);
    if(leave<1)q=between(original,q,leave);
    const pv=inFrontOfTerrain(p),qv=inFrontOfTerrain(q);
    if(!pv && !qv)return;
    if(!pv)p=hillEdge(p,q,false);
    else if(!qv)q=hillEdge(p,q,true);
    commands.push({kind:'line',p,q,color,lineWidth,depth:(1/p.iz+1/q.iz)*.5-bias});
  }
  function light(point,color,radius,bias=0){
    if(frustumCode(point))return;
    const p=screen(point);
    if(inFrontOfTerrain(p))commands.push({kind:'light',p,color,radius,depth:point.z-bias});
  }
  function paint(fog){
    commands.sort((a,b)=>b.depth-a.depth);
    ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
    for(const item of commands){
      const opacity=fog?flightFogOpacity(fog,item.depth):0;
      if(opacity>.996)continue;
      const color=opacity?flightFogColor(item.color,fog,opacity):item.color;
      ctx.beginPath();
      if(item.kind==='face'){
        for(const path of item.paths){
          ctx.moveTo(path[0].x,path[0].y);
          for(let i=1;i<path.length;i++)ctx.lineTo(path[i].x,path[i].y);
          ctx.closePath();
        }
        ctx.fillStyle=color;ctx.fill('evenodd');
      }else if(item.kind==='line'){
        ctx.moveTo(item.p.x,item.p.y);ctx.lineTo(item.q.x,item.q.y);
        ctx.strokeStyle=color;ctx.lineWidth=item.lineWidth;ctx.stroke();
      }else{
        ctx.fillStyle=color;ctx.arc(item.p.x,item.p.y,item.radius,0,2*Math.PI);ctx.fill();
      }
    }
    ctx.restore();
  }
  function occluded(x,y,z,candidates=commands,clearance=2){
    for(const item of candidates){
      if(item.kind!=='face' || item.nearest>=z || x<item.x0 || x>item.x1 || y<item.y0 || y>item.y1)continue;
      let inside=false;
      for(const path of item.paths){
        let a=path.at(-1);
        for(const b of path){
          if((b.y>y)!==(a.y>y) && x<(a.x-b.x)*(y-b.y)/(a.y-b.y)+b.x)inside=!inside;
          a=b;
        }
      }
      if(!inside)continue;
      // Inverse z is affine on a planar face. Test at the actual traffic
      // position, especially on long terminal walls and approaches along a deck.
      const [a,b]=item.paths[0];
      for(const c of item.paths[0].slice(2)){
        const det=(b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y);
        if(Math.abs(det)<1e-5)continue;
        const u=((x-a.x)*(c.y-a.y)-(y-a.y)*(c.x-a.x))/det;
        const v=((b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x))/det;
        const iz=a.iz+u*(b.iz-a.iz)+v*(c.iz-a.iz);
        if(iz>0 && z>1/iz+clearance)return true;
        break;
      }
    }
    return false;
  }
  // A moving object can cover many pixels. Restrict its per-pixel depth tests
  // to static faces that intersect the object's projected rectangle.
  function occludersInBounds(left,top,right,bottom,far){
    return commands.filter(item=>item.kind==='face' && item.nearest<far &&
      left<=item.x1 && right>=item.x0 && top<=item.y1 && bottom>=item.y0);
  }
  return {face:(points,color,bias)=>polygon([points],color,bias),polygon,line,light,paint,occluded,occludersInBounds};
}
