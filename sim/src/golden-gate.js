// Distances along and across the mapped road axis are metres. Each vertex
// sent to the common bridge renderer is WGS84 longitude, latitude and metres MSL.
function buildGoldenGate(builder, bridge) {
  const axis=bridge.centerline, s=bridge.stations;
  const eastM=88060, northM=110990;
  const offsets=[0], directions=[];
  for(let i=1;i<axis.length;i++){
    const dx=(axis[i][0]-axis[i-1][0])*eastM, dy=(axis[i][1]-axis[i-1][1])*northM;
    const len=Math.hypot(dx,dy);
    offsets.push(offsets[i-1]+len);
    directions.push([dx/len,dy/len]);
  }
  function vertex(station,across,z){
    const at=Math.max(0,Math.min(offsets[offsets.length-1],station));
    let lo=0,hi=offsets.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(at<offsets[mid])hi=mid;else lo=mid;
    }
    const delta=at-offsets[lo], [dx,dy]=directions[lo];
    return [axis[lo][0]+(dx*delta+dy*across)/eastM, axis[lo][1]+(dy*delta-dx*across)/northM,z];
  }
  function deckZ(at){
    if(at<s.southTower)return 65+10*at/s.southTower;
    if(at>s.northTower)return 75-9*(at-s.northTower)/(s.end-s.northTower);
    const u=(at-s.southTower)/(s.northTower-s.southTower);
    return bridge.deckAtTowerM+(bridge.deckAtMidspanM-bridge.deckAtTowerM)*4*u*(1-u);
  }
  function cableZ(at){
    if(at<s.southTower || at>s.northTower){
      const u=at<s.southTower?(at-s.southAnchor)/(s.southTower-s.southAnchor):(s.northAnchor-at)/(s.northAnchor-s.northTower);
      return deckZ(at)+5+147*(.18*u+.82*u*u);
    }
    const u=(at-s.southTower)/(s.northTower-s.southTower);
    const sag=bridge.towerTopM-(bridge.deckAtMidspanM+7.2);
    return bridge.towerTopM-sag*4*u*(1-u);
  }
  function samples(a,b,num,callback){
    return Array.from({length:num+1},(_,i)=>callback(a+(b-a)*i/num,i));
  }
  const line=(pts,kind,w,lod=0)=>builder.line(pts,kind,w,lod);
  function strip(a,b,left,right,z,kind,lod){
    builder.face([vertex(a,left,z(a)),vertex(b,left,z(b)),vertex(b,right,z(b)),vertex(a,right,z(a))],kind,lod);
  }
  function box(a,b,left,right,bottom,top,kind){
    const base=[vertex(a,left,bottom),vertex(b,left,bottom),vertex(b,right,bottom),vertex(a,right,bottom)];
    const roof=base.map(p=>[p[0],p[1],top]);
    builder.face(roof,kind);
    for(let i=0;i<4;i++)builder.face([base[i],base[(i+1)%4],roof[(i+1)%4],roof[i]],kind);
  }
  const half=bridge.widthM/2;
  // Slight longitudinal crown and deck edges preserve a legible profile at grazing angles.
  const deckStations=samples(0,s.end,Math.ceil(s.end/40),at=>at);
  for(let i=1;i<deckStations.length;i++){
    const a=deckStations[i-1], b=deckStations[i];
    strip(a,b,-half,half,deckZ,'deck');
    strip(a,b,-9.5,9.5,at=>deckZ(at)+.15,'road',2000);
    for(const side of [-half,half]){
      builder.face([vertex(a,side,deckZ(a)),vertex(b,side,deckZ(b)),
        vertex(b,side,deckZ(b)-1.8),vertex(a,side,deckZ(a)-1.8)],'deckSide');
    }
  }
  for(const side of [-half,half]){
    line(deckStations.map(at=>vertex(at,side,deckZ(at)+1.3)),'rail',.4,1000);
    line(deckStations.map(at=>vertex(at,side,deckZ(at)-7.5)),'truss',.9,1000);
    // Schematic outer Warren truss on each side of the suspended deck.
    const diagonals=samples(s.southAnchor,s.northAnchor,Math.round((s.northAnchor-s.southAnchor)/7.62),
      (at,i)=>vertex(at,side,deckZ(at)-(i%2 ? 7.5 : 1.5)));
    line(diagonals,'truss',.45,6500);
  }
  // Mapped shapes retain the original portal openings and stepped shaft sections.
  for(const part of bridge.towerParts){
    const base=part.ring.map(([lon,lat])=>[lon,lat,part.lo]);
    const roof=part.ring.map(([lon,lat])=>[lon,lat,part.hi]);
    builder.face(roof,part.role);
    for(let j=0;j<base.length;j++){
      const k=(j+1)%base.length;
      builder.face([base[j],base[k],roof[k],roof[j]],part.role);
    }
  }
  // Open steel arch above Fort Point, between the two mapped concrete pylons.
  for(const station of [s.archStart,s.southAnchor,s.northAnchor,s.northAnchorEnd]){
    for(const side of [-1,1]){
      const m=side*(half+1.4);
      box(station-4.2,station+4.2,m-2.7,m+2.7,10,deckZ(station)+4,'anchor');
    }
  }
  for(const side of [-11.8,11.8]){
    const curve=samples(s.archStart,s.southAnchor,24,at=>{
      const u=(at-s.archStart)/(s.southAnchor-s.archStart);
      return vertex(at,side,15+4*u*(1-u)*(deckZ(at)-23.5));
    });
    line(curve,'brace',2.6,1800);
    for(let i=2;i<curve.length-1;i+=3){
      const at=s.archStart+(s.southAnchor-s.archStart)*i/24;
      line([curve[i],vertex(at,side,deckZ(at)-4)],'brace',1.3,4000);
    }
  }
  // The exposed approach bents rise from land on each side of the suspension span.
  for(const [a,b] of [[0,s.archStart],[s.northAnchorEnd,s.end]]){
    const count=Math.ceil((b-a)/44);
    for(let i=1;i<count;i++){
      const at=a+(b-a)*i/count,top=deckZ(at)-5.5;
      const p=vertex(at,0,0),base=Math.min(top-2,Math.max(0,landformElevation(p[0],p[1])??0));
      for(const side of [-10,10])line([vertex(at,side*1.25,base),vertex(at,side,top)],'truss',1.7,1800);
      if(base<top-7){
        line([vertex(at,-12,base+1.4),vertex(at,10,top-1),vertex(at,-10,top-1),vertex(at,12,base+1.4)],'brace',.8,4200);
      }
    }
  }
  for(const side of [-half,half]){
    const spans=[[s.southAnchor,s.southTower,21],[s.southTower,s.northTower,83],[s.northTower,s.northAnchor,21]];
    for(const [a,b,count] of spans){
      line(samples(a,b,Math.ceil((b-a)/19),at=>vertex(at,side,cableZ(at))),'cable',bridge.cableWidthM);
      // Each visible line represents the pair of ropes at a suspender station.
      for(let i=1;i<=count;i++){
        const at=a+(b-a)*i/(count+1);
        const lod=i%4===0?1200:i%2===0?3000:6000;
        line([vertex(at,side,deckZ(at)-.2),vertex(at,side,cableZ(at))],'hanger',.18,lod);
      }
    }
    // Eight main cable lamps per side. Positions represent the installed pattern.
    const lamps=[.22,.72].map(u=>s.southAnchor+(s.southTower-s.southAnchor)*u)
      .concat([.14,.36,.64,.86].map(u=>s.southTower+(s.northTower-s.southTower)*u),
        [.28,.78].map(u=>s.northTower+(s.northAnchor-s.northTower)*u));
    for(const at of lamps)builder.light(vertex(at,side,cableZ(at)+.4),'cableLight',900);
    const count=bridge.roadLamps/2;
    for(let i=0;i<count;i++){
      const at=(i+.5)*s.end/count, head=vertex(at,side*.83,deckZ(at)+7.1);
      line([vertex(at,side,deckZ(at)),vertex(at,side,deckZ(at)+6),head],'rail',.16,14500);
      builder.light(head,'roadLight',i%4===0?800:i%2===0?2300:4800);
    }
  }
  for(const station of [s.southTower,s.northTower]){
    for(const side of [-half,half])builder.light(vertex(station,side,deckZ(station)+1),'towerLight',850);
    builder.light(vertex(station,half,bridge.towerTopM+1),'redLight',850);
  }
}
