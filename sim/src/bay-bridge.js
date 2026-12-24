// The Bay Bridge comprises two double-deck suspension spans west of the island
// and a separate pair of side-by-side decks on the eastern crossing.
function buildBayBridge(builder,model) {
  const eastMetres=111319.49*Math.cos(37.8*Math.PI/180), northMetres=111319.49;
  // A local station and left offset follow each mapped roadway. West to east,
  // positive offset is the northern side, which carries The Bay Lights.
  function alignment(points) {
    const ends=[0],tangents=[];
    for(let i=1;i<points.length;i++){
      const e=(points[i][0]-points[i-1][0])*eastMetres,n=(points[i][1]-points[i-1][1])*northMetres;
      const length=Math.hypot(e,n);
      ends.push(ends.at(-1)+length);tangents.push([e/length,n/length]);
    }
    function section(s){
      let i=1;while(i<ends.length-1 && ends[i]<s)i++;
      return i-1;
    }
    function at(s,offset,z){
      const i=section(s),along=s-ends[i],[e,n]=tangents[i];
      return [points[i][0]+(e*along-n*offset)/eastMetres,points[i][1]+(n*along+e*offset)/northMetres,z];
    }
    function nearest(p){
      let best=Infinity,station=0;
      for(let i=0;i<tangents.length;i++){
        const dx=(p[0]-points[i][0])*eastMetres,dy=(p[1]-points[i][1])*northMetres;
        const [e,n]=tangents[i],proj=Math.max(0,Math.min(ends[i+1]-ends[i],dx*e+dy*n));
        const distance=(dx-proj*e)**2+(dy-proj*n)**2;
        if(distance<best){best=distance;station=ends[i]+proj;}
      }
      return station;
    }
    return {at,ends,section,nearest,length:ends.at(-1)};
  }
  const west=alignment(model.westSupportPoints),east=alignment(model.eastCenterline);
  const beam=(a,b,kind,width,min=0)=>builder.line([a,b],kind,width,min);
  const regular=(a,b,maxStep)=>{
    const n=Math.max(1,Math.ceil((b-a)/maxStep));
    return Array.from({length:n+1},(_,j)=>a+(b-a)*j/n);
  };
  const westZ=s=>{
    const i=west.section(s),f=(s-west.ends[i])/(west.ends[i+1]-west.ends[i]);
    return model.westDeckZ[i]*(1-f)+model.westDeckZ[i+1]*f;
  };
  function frustum(axis,s,w,d,bottom,top,kind,tw=w,td=d,o=0) {
    const ring=(width,depth,z)=>[[-1,-1],[-1,1],[1,1],[1,-1]].map(([ds,of])=>axis.at(s+ds*depth/2,o+of*width/2,z));
    const base=ring(w,d,bottom),cap=ring(tw,td,top);
    for(let j=0;j<4;j++)builder.face([base[j],base[(j+1)%4],cap[(j+1)%4],cap[j]],kind);
    builder.face(cap,kind);
  }
  function roadway(axis,z,half,thick,lowerDeck=false) {
    // Tiled roadway faces keep depth ordering local when cables cross a deck.
    const station=regular(0,axis.length,32);
    for(let i=1;i<station.length;i++){
      const a=station[i-1],b=station[i],za=z(a),zb=z(b);
      const p=axis.at;
      builder.face([p(a,-half,za),p(a,half,za),p(b,half,zb),p(b,-half,zb)],'road');
      for(const side of [-1,1]){
        const off=side*half;
        const sideHeight=lowerDeck?1.3:thick;
        builder.face([p(a,off,za),p(b,off,zb),p(b,off,zb-sideHeight),p(a,off,za-sideHeight)],'deckSide');
        beam(p(a,off,za+.45),p(b,off,zb+.45),'rail',.6,3300);
        if(lowerDeck){
          beam(p(a,off,za-thick),p(b,off,zb-thick),'truss',1.2,3600);
          for(let j=0;j<2;j++){
            const x=a+j*(b-a)/2,y=a+(j+1)*(b-a)/2;
            beam(p(x,off,z(x)-(j===0?thick:1)),p(y,off,z(y)-(j===0?1:thick)),'truss',.65,5500);
          }
        }
      }
    }
  }
  roadway(west,westZ,10,8.3,true);
  const wp=west.at;
  // Four X-braced portals; the transverse opening between the two legs
  // continues through the deck so its silhouette reads clearly from the side.
  for(const i of [2,3,5,6]){
    const s=west.ends[i],deck=westZ(s),top=160;
    frustum(west,s,33,18,-1,7,'pier',31,16);
    for(const side of [-1,1]){
      const zs=[7,deck-9,deck+2,top*.80,top],offset=[13.4,12.3,11.5,10.6,10.1];
      for(let j=1;j<zs.length;j++){
        const corners=(j,hw,hd)=>[[-1,-1],[-1,1],[1,1],[1,-1]].map(([u,v])=>wp(s+u*hd,side*offset[j]+v*hw,zs[j]));
        const lo=corners(j-1,1.82,3.65),hi=corners(j,1.63,3.30);
        for(let k=0;k<4;k++)builder.face([lo[k],hi[k],hi[(k+1)%4],lo[(k+1)%4]],'tower');
        if(j===zs.length-1)builder.face(hi,'tower');
      }
    }
    for(const [lo,hi] of [[9,deck-10],[deck+13,deck+36],[deck+36,deck+59],[deck+59,top-6]]){
      for(const side of [-1,1])beam(wp(s,side*10.9,lo),wp(s,-side*10.3,hi),'brace',1.4,1700);
      beam(wp(s,-11.15,hi),wp(s,11.15,hi),'tower',2);
    }
    beam(wp(s,-11,top-2),wp(s,11,top-2),'tower',2.7);
  }
  // The concrete center anchor and shoreline anchorages have distinct massing.
  frustum(west,west.ends[4],29,60,-2,16,'anchor',26,56);
  frustum(west,west.ends[4],26,56,16,westZ(west.ends[4])+2,'anchor',18,42);
  frustum(west,0,22,33,23,westZ(0)+4,'anchor',19,28);
  frustum(west,west.length,21,31,34,westZ(west.length)+1,'anchor',19,25);
  frustum(west,west.ends[1],25,15,-2,westZ(west.ends[1])-8,'pier',21,10);
  // A parabolic main cable spans each adjacent pair of supports. The side
  // span reaches deck level at the center and shore anchorages.
  for(const [a,b] of [[1,2],[2,3],[3,4],[4,5],[5,6],[6,7]]){
    const start=west.ends[a],finish=west.ends[b],towerA=[2,3,5,6].includes(a),towerB=[2,3,5,6].includes(b);
    const height=t=>{
      const s=start+t*(finish-start),floor=westZ(s)+2.5;
      if(towerA&&towerB)return floor+6.5+(157-floor-6.5)*(2*t-1)**2;
      const f=towerB?t:1-t;
      return floor+(157-floor)*f*f;
    };
    for(const side of [-1,1]){
      const off=side*10.45, stops=regular(start,finish,12.5);
      const strand=stops.map(s=>wp(s,off,height((s-start)/(finish-start))));
      builder.line(strand,'cable',1.25);
      const bays=regular(start,finish,15.5);
      for(let j=1;j<bays.length-1;j++){
        const s=bays[j],h=height((s-start)/(finish-start)),d=westZ(s)+1;
        if(h<d+1)continue;
        beam(wp(s,off,d),wp(s,off,h),'hanger',.23,j%3===0?1400:4300);
        if(side>0 && j%2===0){
          const wave=.55+.24*Math.cos(s*.009)+.15*Math.sin(s*.021);
          for(let z=d+2;z<h-1;z+=5.5){
            // Spatial samples of illuminated northern suspenders; lighting
            // is an artistic rendering of the installation at night.
            const amount=wave+.22*Math.sin(z*.085+s*.014);
            if(amount>.38)builder.light(wp(s,off,z),'artLight',2600,Math.min(1,amount));
          }
        }
      }
    }
  }
  for(let s=18,i=0;s<west.length;s+=54,i++){
    const o=i%2?9.8:-9.8,z=westZ(s);
    beam(wp(s,o,z),wp(s,o,z+6.1),'rail',.19,16500);
    builder.light(wp(s,o,z+6.1),'roadLight',1300);
  }

  // The eastern single-column suspension tower sits between the two
  // carriageways. This is a self-anchored suspension bridge, with hanging
  // rods down to the outer edges of its decks and a swept steel skyway.
  const towerS=east.nearest(model.eastTower), eastDeckZ=s=>Math.max(8,62-.0202*Math.max(0,s-towerS));
  const ep=east.at;
  const axes=model.deckCorridors.slice(1).map(section=>alignment(section.line));
  for(let side=0;side<axes.length;side++){
    const axis=axes[side],half=model.eastWidths[side]/2,ts=axis.nearest(model.eastTower);
    const z=s=>eastDeckZ(towerS+s-ts)+(side===0?5.2:-2.2)*Math.max(0,1-s/450);
    roadway(axis,z,half,4.7);
    for(let s=30;s<axis.length-15;s+=136){
      if(s>ts-188 && s<ts+385)continue;
      frustum(axis,s,9,6.5,-1,z(s)-8,'pier',6,5);
      frustum(axis,s,6,5,z(s)-8,z(s)-4.6,'pier',half*1.5,6);
    }
    for(let s=27;s<axis.length;s+=61){
      const off=(side===0?1:-1)*(half-.55),h=z(s);
      beam(axis.at(s,off,h),axis.at(s,off,h+7.5),'rail',.2,16000);
      builder.light(axis.at(s,off,h+7.5),'roadLight',1500);
    }
  }
  frustum(east,towerS,24,22,-1,9,'pier',23,21);
  for(const ds of [-1,1])for(const side of [-1,1]){
    const corners=(z,off,hd,hw)=>[[-1,-1],[-1,1],[1,1],[1,-1]].map(([u,v])=>ep(towerS+ds*off+u*hd,side*off+v*hw,z));
    const levels=[corners(8,5.4,2.9,3.3),corners(62,4.3,2.5,2.8),corners(139,2.5,1.65,1.9),corners(153,1.95,1.35,1.55)];
    for(let j=1;j<levels.length;j++)for(let k=0;k<4;k++)builder.face([levels[j-1][k],levels[j][k],levels[j][(k+1)%4],levels[j-1][(k+1)%4]],'tower');
    for(let z=32;z<145;z+=19)beam(ep(towerS+ds*3.4,side*3.6,z),ep(towerS-ds*3.4,-side*3.6,z),'brace',1.45,8200);
  }
  frustum(east,towerS,8.7,8.3,152,157,'tower',5.2,4.4);
  frustum(east,towerS,5.2,4.4,157,160,'tower',2.2,2.6);
  for(const direction of [-1,1]){
    const run=direction<0?180:385;
    for(const side of [-1,1]){
      const point=t=>{
        const s=towerS+direction*t*run;
        const deck=eastDeckZ(s);
        const z=deck+2.2+(152-deck-2.2)*(1-t)**1.58;
        const o=side*(2.6+30.8*t);
        return ep(s,o,z);
      };
      const count=Math.ceil(run/9);
      builder.line(Array.from({length:count+1},(_,j)=>point(j/count)),'cable',1.1);
      for(let j=1;j<Math.round(run/13);j++){
        const t=j/Math.round(run/13),s=towerS+direction*t*run;
        beam(point(t),ep(s,side*33.4,eastDeckZ(s)+.6),'hanger',.32,j%3===0?1700:4500);
      }
    }
  }
}
