// Aircraft-local coordinates are metres, with +z towards the nose and +y up.
// Traffic and the inspection camera project the same geometry at different levels of detail.
const aircraftTrafficMeshes=new Map();
let lastInspectedProfile=null, inspectionMeshes={};
function aircraftMesh(profile,mode,gearDown=mode!=='traffic'){
  const detailed=mode!=='traffic', cutaway=mode==='cutaway';
  const trafficKey=[profile.type,profile.family,profile.livery.known?profile.operatorCode:'',profile.fan?.inches,gearDown && profile.family==='rotor'].join('|');
  if(detailed){
    if(lastInspectedProfile!==profile){lastInspectedProfile=profile;inspectionMeshes={};}
    if(inspectionMeshes[mode])return inspectionMeshes[mode];
  }else if(aircraftTrafficMeshes.has(trafficKey))return aircraftTrafficMeshes.get(trafficKey);

  const {length:L,span:S,livery,type}=profile, R=profile.width/2;
  const rotor=profile.family==='rotor', glider=profile.family==='glider';
  const biplane=['ST75','PTS1','WACF'].includes(type),canard=type==='LGEZ';
  const jet=profile.family==='jet', airliner=jet && profile.width>=2.6;
  const jumbo=/^B74/.test(type), doubleDeck=/^A38/.test(type);
  const rear=profile.mount==='rear' || (profile.mount==='mixed' && /^F/.test(type)), cargo=profile.cabin?.kind==='cargo';
  const high=profile.wing==='high', wingY=R*(high?.76:jet?-.37:-.25);
  const finHeight=R*(rotor?1.5:airliner?3.5:2.2);
  const vertices=[],faces=[];
  function vertex(x,y,z){vertices.push([x,y,z]);return vertices.length-1;}
  function panel(coords,color,depthBias=0){faces.push({indices:coords.map(p=>vertex(...p)),color,depthBias});}
  function shaded(hex,amount){
    const rgb=parseInt(hex.slice(1),16);
    const c=shift=>Math.min(255,Math.max(0,Math.round(((rgb>>shift)&255)*amount + (amount>1?(amount-1)*25:0))));
    return 'rgb('+c(16)+','+c(8)+','+c(0)+')';
  }
  const radial=(detailed?24:10);
  const shell=Array.from({length:radial},(_,i)=>{
    const angle=(i+.5)*2*Math.PI/radial;
    return shaded(livery.body,.77+.24*Math.cos(angle-.48));
  });
  const tailPaint=Array.from({length:radial},(_,i)=>shaded(livery.tail,.82+.18*Math.cos((i+.5)*2*Math.PI/radial)));
  const blueBelly=['AMX','DAL','BAW','UAL'].includes(profile.operatorCode);
  const tailWrap=['DLH','SWA','UPS'].includes(profile.operatorCode);
  const dolphin=rotor && type==='AS65';
  const coastGuard=dolphin && profile.operatorCode==='USCG';
  const mainBody=dolphin
    ? [[-.378,.14,.17,.55],[-.29,.24,.23,.49],[-.20,.49,.5,.28],[-.11,.9,.84,.09],[-.01,1,1,0],[.15,1,.97,-.01],[.21,.91,.84,-.05],[.285,.70,.57,-.21],[.337,.39,.32,-.35],[.35,.04,.10,-.40]]
    : rotor
    ? [[hasDuctedTail(type)?-.39:-.50,.08,.10,.53],[-.23,.26,.28,.45],[-.12,.85,.92,.08],[.14,1,1,0],[.32,.75,.80,-.02],[.40,.12,.32,-.20]]
    : [[-.50,.03,.09,.69],[-.46,.29,.35,.52],[-.37,.72,.69,.24],[-.28,.96,.95,.04],[-.20,1,1,0],[.24,1,1,0],[.33,.96,.97,-.02],[.40,.79,.80,-.07],[.46,.49,.50,-.13],[.49,.23,.22,-.19],[.50,.025,.035,-.22]];
  function bodySection(z){
    let i=1;
    while(i<mainBody.length-1 && z>mainBody[i][0])i++;
    const a=mainBody[i-1],b=mainBody[i],t=Math.max(0,Math.min(1,(z-a[0])/(b[0]-a[0])));
    return [1,2,3].map(n=>a[n]+(b[n]-a[n])*t);
  }
  function bodyPoint(z,angle,offset=0){
    const [rw,rh,lift]=bodySection(z);
    const raised=jumbo?Math.max(0,Math.min(1,(z-.02)/.11,(.46-z)/.10))*.45:0;
    const y=Math.cos(angle);
    return [(R*rw+offset)*Math.sin(angle),R*(lift+rh*y+raised*Math.max(0,y)) + offset*y,z*L];
  }
  const from=rotor?-.12:-.265,to=rotor?.20:.300;
  const sections=new Set(mainBody.map(p=>p[0]));
  if(coastGuard){
    sections.add(-.212);sections.add(-.152);
  }
  if(detailed){
    sections.add(from);sections.add(to);
    for(let z=-.32;z<Math.min(.40,mainBody.at(-1)[0]);z+=.035)sections.add(z);
  }
  const stations=[...sections].sort((a,b)=>a-b);
  let prev;
  for(let k=0;k<stations.length;k++){
    const z=stations[k], ring=[];
    // Angle the mesh stations at the painted band so the stripe stays continuous.
    const slant=coastGuard?.048*Math.max(0,Math.min(1,(z+.304)/.090,(-.050-z)/.094)):0;
    for(let j=0;j<radial;j++){
      const arc=j*2*Math.PI/radial;
      ring.push(vertex(...bodyPoint(z-slant*Math.cos(arc),arc)));
    }
    if(prev){
      const mid=(stations[k-1]+z)/2;
      for(let j=0;j<radial;j++){
        const next=(j+1)%radial,arc=(j+.5)*2*Math.PI/radial;
        if(cutaway && mid>from && mid<to && Math.cos(arc)>-.63)continue;
        const painted=(blueBelly && Math.cos(arc)<-.62) || (tailWrap && mid<-.402+.037*Math.cos(arc));
        let color=painted?tailPaint[j]:shell[j];
        if(coastGuard){
          if(mid>-.212 && mid<-.152)color=shaded(livery.accent,.91+.09*Math.cos(arc));
          if(mid>.321)color='#28353c';
        }
        faces.push({indices:[prev[j],prev[next],ring[next],ring[j]],color});
      }
    }else faces.push({indices:ring,color:shell[radial/2]});
    prev=ring;
  }
  faces.push({indices:prev,color:shell[0]});
  // Windshield panels sit on the curved nose contour.
  const cockpitStart=airliner?.362:.225, cockpitLength=airliner?.040:.12;
  if(!rotor)for(const side of [-1,1]){
    for(let pane=0;pane<3;pane++){
      const low=.17+pane*.44,highAngle=low+.39;
      const back=(angle)=>cockpitStart-(airliner?.024:.042)*angle;
      const front=(angle)=>back(angle)+cockpitLength*(1-.15*angle);
      panel([bodyPoint(back(low),side*low,R*.035),bodyPoint(front(low),side*low,R*.035),
        bodyPoint(front(highAngle),side*highAngle,R*.035),bodyPoint(back(highAngle),side*highAngle,R*.035)],
        pane===0?'#283d4d':'#293d47',-R*.33);
    }
  }
  if(!rotor && detailed && !cutaway && profile.known && !cargo){
    const count=Math.max(2,Math.floor((to-from)*L/(airliner?.82:.67)));
    function windows(yAngle,spacing){
      for(let i=0;i<count;i+=spacing){
        const z=from+(i+.5)/count*(to-from);
        for(const side of [-1,1]){
          const size=Math.min(.005,.16/L);
          panel([bodyPoint(z-size,side*(yAngle-.09),R*.017),bodyPoint(z+size,side*(yAngle-.09),R*.017),
            bodyPoint(z+size,side*(yAngle+.10),R*.017),bodyPoint(z-size,side*(yAngle+.10),R*.017)],'#304758',-R*.29);
        }
      }
    }
    windows(doubleDeck?1.60:1.32,1);
    if(doubleDeck)windows(.87,1);
    if(jumbo){
      for(let i=0;i<9;i++){
        const z=.10+i*.018;
        for(const side of [-1,1])panel([bodyPoint(z,side*.72,R*.024),bodyPoint(z+.005,side*.72,R*.024),bodyPoint(z+.005,side*.81,R*.024),bodyPoint(z,side*.81,R*.024)],'#334553',-R*.27);
      }
    }
  }

  const wingFinish=cutaway?'#667982':'#c8d3d8';
  const finRoot=-.28*L, finTip=-.445*L, finAft=-.483*L;
  function wing(side){
    const sweep=jet?.24:canard?.30:glider?.07:.045;
    const chord=airliner?.205:glider?.082:.18;
    if(biplane){
      const upper=1.8*R;
      panel([[0,upper,.20*L],[side*S*.47,upper,.16*L],[side*S*.5,upper,.09*L],
        [side*S*.49,upper,-.025*L],[0,upper,-.045*L]],wingFinish);
      const x=side*S*.32;
      for(const z of [-.05*L,.09*L])panel([[x,wingY+.36*R,z],[x,upper,z+.04*L],
        [x,upper,z+.05*L],[x,wingY+.36*R,z+.01*L]],'#56666b');
    }
    const sections=[
      [.018, .122, chord*1.2, 0],
      [.23, .122-sweep*.41, chord*.80, .28],
      [.39, .122-sweep*.76, chord*.47, .55],
      [.50, .122-sweep, chord*.24, .80],
    ];
    let last=null;
    for(const [x,lead,ch,lift] of sections){
      const X=side*S*x,Y=wingY+R*lift;
      const span=[ [X,Y,L*lead], [X,Y+.10*R,L*(lead-.25*ch)], [X,Y+.02*R,L*(lead-.74*ch)], [X,Y-.035*R,L*(lead-ch)], [X,Y-.12*R,L*(lead-.28*ch)] ];
      if(last)for(let j=0;j<5;j++){
        const n=(j+1)%5;
        const colors=[shaded(wingFinish,1.08),wingFinish,shaded(wingFinish,.85),shaded(wingFinish,.66),shaded(wingFinish,.77)];
        panel([last[j],span[j],span[n],last[n]],colors[j]);
      }
      last=span;
    }
    const hasWinglet=/^(A(19N|20N|21N|359|35K)|B(37[789]|38M|39M)|E(170|175|190|195)|CRJ|CL|GLF)/.test(type);
    if(hasWinglet || canard){
      const edge=last[0],aft=last[3],height=R*(canard?2.6:/^A35/.test(type)?1.0:1.15);
      panel([edge,[edge[0]+side*R*.4,edge[1]+height,edge[2]-R*.6],
        [aft[0]+side*R*.37,aft[1]+height*.94,aft[2]-R*.2],aft],livery.tail);
    }
    if(canard){
      panel([[0,R*.17,L*.36],[side*S*.20,R*.18,L*.36],[side*S*.19,R*.18,L*.30],[0,R*.17,L*.26]],wingFinish);
      return;
    }
    const stabY=rear?finHeight*.87:R*.62;
    panel([[0,stabY,-L*.31],[side*S*.188,stabY+R*.38,-L*.435],
      [side*S*.182,stabY+R*.35,-L*.465],[0,stabY-.07*R,-L*.445]],shaded(wingFinish,side<0?.91:1));
  }
  if(!rotor)for(const side of [-1,1])wing(side);
  if(!canard && !rotor)for(const side of [-1,1]){
    const x=side*R*.135;
    const a=[x,R*.62,finRoot], b=[x*.25,finHeight,finTip], c=[x*.23,finHeight*.96,finAft], d=[x,R*.63,finAft];
    panel([a,b,c,d],shaded(livery.tail,side<0?1:.84));
    if(livery.known){
      function interpolate(p,q,t){return p.map((v,i)=>v+(q[i]-v)*t);}
      const stripe=[interpolate(a,b,.43),interpolate(a,b,.57),interpolate(d,c,.76),interpolate(d,c,.64)];
      panel(stripe.map(p=>[p[0]+side*.015*R,p[1],p[2]]),livery.accent);
    }
  }
  if(!canard && !rotor)panel([[-R*.035,finHeight,finTip],[R*.035,finHeight,finTip],[R*.032,finHeight*.96,finAft],[-R*.032,finHeight*.96,finAft]],shaded(livery.tail,1.2));

  function propeller(x,y,z,r,blades){
    for(let i=0;i<blades;i++){
      const a=i*2*Math.PI/blades+.23, c=Math.cos(a),s=Math.sin(a);
      const p=(radius,width)=>[x+r*(c*radius-s*width),y+r*(s*radius+c*width),z];
      panel([p(.07,-.08),p(.82,-.09),p(1,.015),p(.88,.085),p(.18,.05)],'#536570');
      if(detailed)panel([p(.86,-.073),p(1,.015),p(.94,.054),p(.84,.047)],'#d7e0df');
    }
  }
  // Axial nacelle sections form the exhaust, outer cowl, metallic intake lip and recessed fan.
  function engine(x,y,z,r,isProp){
    const rings=[],count=detailed?16:8;
    const material=[['#485662',.50,-1.62],['#858e93',.64,-1.31],[livery.body,.89,-1.0],
      [livery.body,1,.43],['#c3cdd1',.98,1.12],['#78848b',.90,1.14],['#233039',.866,.91]];
    for(let k=0;k<material.length;k++){
      const [color,radius,forward]=material[k],ring=[];
      for(let j=0;j<count;j++){
        const a=j*2*Math.PI/count;
        const scallop=k===2 && /^(B3[89]M|B78)/.test(type) && j%2 ? -.22 : 0;
        const lowerCowl=k>=2 && k<=4 && /^B73[6789]$/.test(type)?Math.max(-.88,Math.cos(a)):Math.cos(a);
        ring.push(vertex(x+Math.sin(a)*radius*r,y+lowerCowl*radius*r,z+(forward+scallop)*r));
      }
      if(k===0)faces.push({indices:ring,color:'#202a2e'});
      else for(let j=0;j<count;j++){
        const n=(j+1)%count, amount=.75+.25*Math.cos((j+.5)*2*Math.PI/count-.5);
        faces.push({indices:[rings[k-1][j],ring[j],ring[n],rings[k-1][n]],color:shaded(color,amount)});
      }
      rings.push(ring);
    }
    const end=z+.918*r;
    faces.push({indices:rings.at(-1),color:'#1c282f'});
    if(detailed && !isProp)for(let i=0;i<12;i++){
      const a=i*2*Math.PI/12;
      const fan=(radius,offset)=>[x+r*radius*Math.sin(a+offset),y+r*radius*Math.cos(a+offset),end+.012*r];
      panel([fan(.15,0),fan(.86,.24),fan(.72,.38),fan(.15,.13)],'#53656d');
    }
    if(detailed){
      const spinner=[];
      for(let j=0;j<10;j++)spinner.push([x+r*.18*Math.sin(j*2*Math.PI/10),y+r*.18*Math.cos(j*2*Math.PI/10),end+.04*r]);
      panel(spinner,'#adb7b9');
    }
    if(isProp)propeller(x,y,z+r*1.2,r*2.1,profile.family==='light'?3:4);
  }
  const number=profile.engines ?? 0, isProp=profile.family==='prop' || profile.family==='light';
  if(profile.known && !rotor && number>0){
    if(profile.mount==='nose'){
      // The piston or turboprop sits inside the cowling; its exposed propeller is at the nose.
      propeller(0,-R*.18,L*.502,Math.min(R*1.6,S*.12),profile.family==='prop'?4:2);
    }else if(canard){
      propeller(0,0,-L*.475,R*1.9,2);
    }else if(isProp && rear && number===1){
      engine(0,R*1.13,-L*.07,R*.42,false);
      propeller(0,R*1.13,-L*.07-R*.71,R*1.35,3);
    }else if(type==='C337'){
      for(const sign of [-1,1])propeller(0,0,sign*L*.47,R*1.5,2);
    }else{
      const wingCount=profile.mount==='mixed'?number-1:number;
      const r=profile.fan ? profile.fan.inches*.0254/(2*.86) : R*(rear?.52:airliner?(profile.width>5 && number===2?.63:.57):.52);
      for(let i=0;i<Math.floor(wingCount/2);i++)for(const side of [-1,1]){
        const x=side*(rear?R*1.33:S*(.18+i*.145));
        const y=rear?R*.47:wingY+(isProp?-.10:-.69)*R+i*.24*R;
        const z=L*(rear?-.29:.065-i*.088);
        if(rear){
          panel([[x*.48,y,z+r*.55],[x,y,z+r*.52],[x,y,z-r],[x*.48,y,z-r*.9]],'#879ca5');
        }else{
          const top=wingY+R*(.31+i*.23);
          for(const sideFace of [-1,1]){
            const sx=x+sideFace*r*.19;
            panel([[sx,y+r*.58,z+.68*r],[sx,top,z-.55*r],[sx,top,z-2.10*r],[sx,y+r*.56,z-1.16*r]],
              sideFace<0?'#81939e':'#9cabaf');
          }
        }
        engine(x,y,z,r,isProp);
      }
      if(profile.mount==='mixed')engine(0,finHeight*.60,-L*.421,R*.52,false);
    }
  }
  const rotorHub=rotor ? buildRotorcraft(profile,{L,S,R,detailed,cutaway,gearDown,bodyPoint,panel,shaded,vertices,propeller}) : null;
  if(cutaway)buildCabin(profile,{L,R,radial,from,to,bodyPoint,panel});
  const model={vertices,faces,rotorHub};
  if(detailed)inspectionMeshes[mode]=model;
  else{
    if(aircraftTrafficMeshes.size>=96)aircraftTrafficMeshes.delete(aircraftTrafficMeshes.keys().next().value);
    aircraftTrafficMeshes.set(trafficKey,model);
  }
  return model;
}

function buildCabin(profile,{L,R,radial,from,to,bodyPoint,panel}){
  const cabin=profile.cabin, decks=cabin?.decks??1;
  const ringCount=Math.max(4,Math.min(31,Math.round((to-from)*L/1.45)));
  // Perimeter hoops and longitudinal members mark the uncovered structure.
  // Leave most roof hoops open to expose seats, aisles and cargo pallets.
  for(let k=0;k<=ringCount;k++){
    const z=from+(to-from)*k/ringCount;
    const end=k===0 || k===ringCount;
    const roofHoop=k%Math.max(2,Math.round(ringCount/(cabin?3:5)))===0;
    const lineWidth=R*(end?.075:.035)/L;
    for(let j=0;j<radial;j++){
      const a=j*2*Math.PI/radial,b=(j+1)*2*Math.PI/radial;
      if(!end && !roofHoop && Math.cos((a+b)/2)>.11)continue;
      panel([bodyPoint(z-lineWidth,a,.022*R),bodyPoint(z+lineWidth,a,.022*R),
        bodyPoint(z+lineWidth,b,.022*R),bodyPoint(z-lineWidth,b,.022*R)],end?'#80cfcb':'#7199a1');
    }
  }
  for(const side of [-1,1]){
    for(const angle of [1.63,2.02]){
      for(let i=0;i<8;i++){
        const z=from+(to-from)*i/8,next=from+(to-from)*(i+1)/8;
        panel([bodyPoint(z,side*(angle-.02),R*.024),bodyPoint(next,side*(angle-.02),R*.024),
          bodyPoint(next,side*(angle+.02),R*.024),bodyPoint(z,side*(angle+.02),R*.024)],'#7fb9bb');
      }
    }
  }
  function slab(x,y,z,w,h,len,color){
    const xl=x-w/2,xr=x+w/2,za=z-len/2,zb=z+len/2;
    panel([[xl,y+h,za],[xl,y+h,zb],[xr,y+h,zb],[xr,y+h,za]],color);
    panel([[xl,y,za],[xl,y,zb],[xl,y+h,zb],[xl,y+h,za]],'#40545c');
    panel([[xr,y,za],[xr,y,zb],[xr,y+h,zb],[xr,y+h,za]],'#566c73');
    panel([[xl,y,zb],[xr,y,zb],[xr,y+h,zb],[xl,y+h,zb]],'#51666a');
    panel([[xl,y,za],[xr,y,za],[xr,y+h,za],[xl,y+h,za]],'#4d666b');
  }
  for(let deck=0;deck<decks;deck++){
    const y=decks===1?-.26*R:(deck===0?-.47:.25)*R;
    const deckWidth=(decks===1?1.70:1.56)*R;
    const deckStart=from*L,deckEnd=to*L;
    // The painter sorts face centres; a single full-width tile can paint
    // over seats on the far side. Deck cells stay smaller than a seat.
    const nx=Math.max(2,Math.ceil(deckWidth/.34));
    const nz=Math.max(4,Math.ceil((deckEnd-deckStart)/.4));
    for(let i=0;i<nz;i++){
      const za=deckStart+(deckEnd-deckStart)*i/nz,zb=deckStart+(deckEnd-deckStart)*(i+1)/nz;
      for(let j=0;j<nx;j++){
        const xl=deckWidth*(j/nx-.5),xr=deckWidth*((j+1)/nx-.5);
        panel([[xl,y,za],[xl,y,zb],[xr,y,zb],[xr,y,za]],'#344a54');
      }
    }
    if(!cabin)continue;
    if(cabin.kind==='cargo'){
      const groups=Math.max(2,Math.floor((deckEnd-deckStart)/(R*1.6)));
      const stride=(deckEnd-deckStart)/groups;
      for(let i=0;i<groups;i++){
        const z=deckStart+stride*(i+.5);
        slab(0,y,z,deckWidth*.76,R*.56,stride*.77,'#b8aa83');
        for(const side of [-1,1])panel([[side*deckWidth*.22,y+R*.562,z-stride*.38],[side*deckWidth*.22+.045,y+R*.562,z-stride*.38],
          [side*deckWidth*.22+.045,y+R*.562,z+stride*.38],[side*deckWidth*.22,y+R*.562,z+stride*.38]],'#82755e');
      }
      continue;
    }
    const sections=cabin.sections?.length?cabin.sections:[{blocks:cabin.blocks,rows:cabin.rows}];
    const total=sections.reduce((sum,s)=>sum+s.rows,0);
    if(!total)continue;
    const pitch=(deckEnd-deckStart)*.94/total;
    let row=0;
    for(const section of sections){
      const seats=section.blocks.reduce((sum,n)=>sum+n,0);
      if(!seats)continue;
      const unit=deckWidth/(seats+(section.blocks.length-1)*.89+.18);
      const w=unit*.80,backHeight=Math.min(unit*.98,R*.65);
      const seatColor=sections.length>1 && section===sections[0]?'#d4b992':'#9bbac1';
      for(let r=0;r<section.rows;r++,row++){
        const z=deckEnd-(deckEnd-deckStart)*.03-(row+.5)*pitch;
        let x=-deckWidth/2+unit*.59;
        for(const block of section.blocks){
          for(let n=0;n<block;n++,x+=unit){
            const x0=x-w/2,x1=x+w/2,seatY=y+unit*.21;
            const back=z-pitch*.28,front=z+pitch*.21,lean=Math.min(unit*.10,pitch*.13);
            panel([[x0,seatY,back],[x1,seatY,back],[x1,seatY,front],[x0,seatY,front]],'#6b858f');
            panel([[x0,seatY-unit*.12,front],[x1,seatY-unit*.12,front],[x1,seatY,front],[x0,seatY,front]],'#506770');
            panel([[x0,seatY,back],[x1,seatY,back],[x1,seatY+backHeight,back-lean],[x0,seatY+backHeight,back-lean]],seatColor);
            panel([[x0,seatY+backHeight,back-lean],[x1,seatY+backHeight,back-lean],[x1,seatY+backHeight,back-lean-pitch*.065],[x0,seatY+backHeight,back-lean-pitch*.065]],'#dae2dd');
          }
          x+=unit*.89;
        }
      }
    }
  }
}

// Painter's ordering is shared across perspective and orthographic cameras. A
// slight seam overdraw prevents hairlines between two adjacent coplanar faces.
function paintAircraftMesh(ctx,model,projected,seam,paintColor){
  const surfaces=[];
  for(const face of model.faces){
    let depth=0,visible=true;
    for(const i of face.indices){
      if(!projected[i]){visible=false;break;}
      depth+=projected[i].z;
    }
    if(visible)surfaces.push({face,depth:depth/face.indices.length+(face.depthBias??0)});
  }
  surfaces.sort((a,b)=>b.depth-a.depth);
  ctx.lineJoin='round';ctx.lineWidth=seam;
  for(const {face} of surfaces){
    ctx.fillStyle=ctx.strokeStyle=paintColor?paintColor(face.color):face.color;
    ctx.beginPath();
    const first=projected[face.indices[0]];ctx.moveTo(first.x,first.y);
    for(let i=1;i<face.indices.length;i++){const p=projected[face.indices[i]];ctx.lineTo(p.x,p.y);}
    ctx.closePath();ctx.fill();ctx.stroke();
  }
}

function drawAircraftInspection(ctx,profile,{width,height,yaw=40,pitch=18,zoom=1,cutaway=false}){
  const model=aircraftMesh(profile,cutaway?'cutaway':'exterior');
  const ry=yaw*Math.PI/180,rx=pitch*Math.PI/180;
  const sy=Math.sin(ry),cy=Math.cos(ry),sp=Math.sin(rx),cp=Math.cos(rx);
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  const projected=model.vertices.map(([x,y,z])=>{
    const toward=x*sy+z*cy, px=x*cy-z*sy,py=toward*sp-y*cp;
    minX=Math.min(minX,px);maxX=Math.max(maxX,px);minY=Math.min(minY,py);maxY=Math.max(maxY,py);
    return {x:px,y:py,z:-(toward*cp+y*sp)};
  });
  // Fit the posed aircraft in the studio. Its fuselage, span and tail height
  // occupy very different proportions in a side elevation and a plan view.
  const baseScale=Math.min(width*.86/Math.max(1,maxX-minX),height*.87/Math.max(1,maxY-minY));
  const scale=baseScale*zoom, offsetX=width/2-(minX+maxX)*scale/2, offsetY=height/2-(minY+maxY)*scale/2;
  for(const p of projected){p.x=offsetX+p.x*scale;p.y=offsetY+p.y*scale;}
  ctx.save();paintAircraftMesh(ctx,model,projected,cutaway?.46:.76);ctx.restore();
}

function drawMapAirframe(ctx,profile,{heading,pitch,pixelsPerMetre,rotorPhase=0,gearDown=false}){
  const model=aircraftMesh(profile,'traffic',gearDown);
  const yaw=heading*Math.PI/180,tilt=pitch*Math.PI/180;
  const ch=Math.cos(yaw),sh=Math.sin(yaw),cp=Math.cos(tilt),sp=Math.sin(tilt);
  const projected=posedRotorVertices(model,rotorPhase).map(([x,y,z])=>({
    x:(x*ch+z*sh)*pixelsPerMetre,
    y:((x*sh-z*ch)*cp-y*sp)*pixelsPerMetre,
    z:(-x*sh+z*ch)*sp-y*cp
  }));
  ctx.save();paintAircraftMesh(ctx,model,projected,.42);ctx.restore();
}
