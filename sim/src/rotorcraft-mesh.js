// Local axes and dimensions match the fixed-wing mesh. H-65 visual references:
// https://www.airbus.com/en/products-services/helicopters/military-helicopters/mh-65
// https://www.dcms.uscg.mil/Portals/10/CG-9/Acquisition%20PDFs/Factsheets/MH65_120224.pdf
function hasDuctedTail(type){return ['AS65','EC35','EC30','EC45'].includes(type);}
function buildRotorcraft(profile,{L,S,R,detailed,cutaway,gearDown,bodyPoint,panel,shaded,vertices,propeller}){
  const {type,livery}=profile;
  const dolphin=type==='AS65',gyro=type==='CDUS';
  const enclosed=hasDuctedTail(type);
  const wheeled=dolphin || type==='S76' || type==='A139' || gyro;
  const blades=({R22:2,B06:2,CDUS:2,AS50:3,EC30:3,H500:5,A139:5})[type] ?? 4;
  const bladeY=R*(dolphin?1.93:1.62),hubZ=L*(dolphin?.066:.055);

  // Transverse rings in the y/z plane serve both the fan shroud and tires.
  function wheelRing(x,y,z,radius,angle){
    return [x,y+Math.sin(angle)*radius,z+Math.cos(angle)*radius];
  }
  function hoop(x,y,z,outer,inner,halfWidth,paint,count){
    for(let j=0;j<count;j++){
      const a=j*2*Math.PI/count,b=(j+1)*2*Math.PI/count;
      const face=(side,rad,angle)=>wheelRing(x+side*halfWidth,y,z,rad,angle);
      const rim=shaded(paint,.87+.13*Math.sin((a+b)/2));
      for(const side of [-1,1]){
        panel([face(side,outer,a),face(side,outer,b),face(side,inner,b),face(side,inner,a)],paint);
      }
      panel([face(-1,outer,a),face(1,outer,a),face(1,outer,b),face(-1,outer,b)],rim);
      panel([face(-1,inner,a),face(1,inner,a),face(1,inner,b),face(-1,inner,b)],'#58676c');
    }
  }

  // Cabin glazing wraps the lowered nose, with distinct pilot doors and windows.
  for(const side of [-1,1]){
    function pane(z0,z1,a0,a1,slant,paint){
      const point=(z,a)=>bodyPoint(z,side*a,R*.022);
      panel([point(z0,a0),point(z1,a0),point(z1+slant,a1),point(z0+slant,a1)],paint,-R*.18);
    }
    pane(.159,dolphin?.260:.278,.045,.77,.039,'#416377');
    pane(.152,dolphin?.267:.278,.815,1.54,.027,'#304957');
    if(!cutaway){
      pane(.045,.143,.94,1.68,.008,'#273e4b');
      pane(-.075,.028,1.02,1.66,.008,'#344b57');
    }
    const stabX=side*S*(dolphin?.15:.125),stabY=R*.56;
    panel([[0,stabY,-L*.265],[stabX,stabY,-L*.295],[stabX,stabY,-L*.334],[0,stabY,-L*.327]],
      shaded(livery.tail,side<0?.95:1.05));
    if(dolphin)panel([[stabX,stabY+.32*R,-L*.298],[stabX,stabY+.29*R,-L*.326],
      [stabX,stabY-.42*R,-L*.342],[stabX,stabY-.43*R,-L*.318]],livery.body);
  }

  if(!gyro){
    const y=R*(dolphin?.57:.76),z=L*(dolphin?-.442:-.45);
    if(enclosed){
      const radius=R*(dolphin?.93:.73),inner=radius*.68;
      hoop(0,y,z,radius,inner,R*.18,livery.tail,detailed?24:14);
      for(const side of [-1,1]){
        const x=side*R*.135;
        panel([[x,y+radius*.67,z+radius*.46],[x*.58,y+radius*2.18,z-radius*.12],
          [x*.55,y+radius*2.24,z-radius*.60],[x,y+radius*.60,z-radius*.66]],shaded(livery.tail,side<0?.85:1.04));
      }
      const fanBlades=detailed?10:6;
      for(let j=0;j<fanBlades;j++){
        const a=j*2*Math.PI/fanBlades;
        const pt=(r,angle)=>wheelRing(0,y,z,inner*r,angle);
        panel([pt(.10,a-.27),pt(.98,a),pt(.97,a+.22),pt(.10,a+.31)],'#aab7b8');
      }
    }else{
      for(const side of [-1,1]){
        const x=side*R*.11;
        panel([[x,y-R*.33,z+R*.77],[x*.4,y+R*1.18,z],[x*.4,y+R*1.19,z-R*.32],
          [x,y-R*.33,z-R*.15]],shaded(livery.tail,side<0?.87:1.04));
      }
      for(let j=0;j<2;j++){
        const a=j*Math.PI+.43, tip=(r,t)=>wheelRing(-R*.27,y,z,r*R,a+t);
        panel([tip(.06,-.29),tip(.91,-.085),tip(.94,.045),tip(.09,.28)],'#819398');
      }
    }
  }
  if(wheeled && (gearDown || gyro)){
    const wheelR=R*.22,centerY=-profile.groundHeight+wheelR;
    for(const [side,pos] of [[-1,-.069],[1,-.069],[0,.224]]){
      const x=side*R*.90,z=L*pos;
      panel([[x,centerY,z-.09*R],[x,centerY,z+.09*R],[x*.79,-R*.61,z+.08*R],[x*.79,-R*.61,z-.09*R]],'#849197');
      hoop(x,centerY,z,wheelR,wheelR*.31,R*.085,'#333c41',detailed?12:8);
    }
  }else if(!wheeled){
    for(const side of [-1,1]){
      const x=side*R*.93,low=-profile.groundHeight+.10*R;
      panel([[x,low,-.135*L],[x,low-R*.10,-.135*L],[x,low-R*.10,.204*L],[x,low+.10*R,.235*L],[x,low,.194*L]],'#939e9f');
      for(const z of [-L*.060,L*.130])panel([[side*R*.5,-R*.65,z],[x,low,z-.04*R],
        [x,low,z+.08*R],[side*R*.5,-R*.65,z+.11*R]],'#74858a');
    }
  }

  // Paired turboshaft fairings sit above the rescue cabin and exhaust aft.
  if(dolphin){
    for(const side of [-1,1]){
      const rings=[[-.15,.30],[-.116,.45],[-.016,.60],[.067,.56],[.105,.27]].map(([z,r])=>
        Array.from({length:8},(_,j)=>[R*(side*.42+Math.sin(j*Math.PI/4)*r),R*(.90+Math.cos(j*Math.PI/4)*r),z*L]));
      panel(rings[0],'#212e36');panel(rings.at(-1),'#38484e');
      for(let i=1;i<rings.length;i++)for(let j=0;j<8;j++){
        const n=(j+1)%8;
        panel([rings[i-1][j],rings[i-1][n],rings[i][n],rings[i][j]],shaded(livery.body,.86+.18*Math.cos(j*Math.PI/4)));
      }
    }
  }
  if(gyro){
    propeller(0,R*.4,-L*.18,R*1.75,3);
    panel([[0,R*.42,-L*.35],[0,R*1.78,-L*.47],[0,R*1.85,-L*.51],[0,R*.34,-L*.50]],livery.tail);
  }
  for(const side of [-1,1]){
    const x=side*R*.095;
    panel([[x,R*.84,hubZ-.12*R],[x,bladeY,hubZ-.09*R],[x,bladeY,hubZ+.09*R],[x,R*.84,hubZ+.15*R]],'#849499');
  }
  const start=vertices.length;
  for(let j=0;j<blades;j++){
    const a=j*2*Math.PI/blades+.34,sz=S/2;
    const p=(r,t)=>[sz*(r*Math.sin(a)+t*Math.cos(a)),bladeY-R*.09*r*r,hubZ+sz*(r*Math.cos(a)-t*Math.sin(a))];
    panel([p(.04,-.015),p(.24,-.024),p(.95,-.026),p(1,-.008),p(.99,.017),p(.20,.028)],'#808f94');
    if(detailed)panel([p(.92,-.026),p(.96,-.022),p(.96,.018),p(.92,.019)],'#d5d7cd',-.014);
  }
  return {z:hubZ,start,end:vertices.length,blades};
}

// Blade phase is tied to recorded time. Ground reports do not include engine
// state, so leave the rotor still when a ground target is stationary.
function rotorPhaseAt(point,frame,at){
  if(frame.family!=='rotor' || (point.segment.kind && !(point.speed>1)))return 0;
  return ((at*1.37)%1+1)%1;
}
function posedRotorVertices(model,phase){
  const hub=model.rotorHub;
  if(!hub || !phase)return model.vertices;
  const angle=phase*2*Math.PI/hub.blades,c=Math.cos(angle),s=Math.sin(angle);
  const all=model.vertices.slice();
  for(let i=hub.start;i<hub.end;i++){
    const [x,y,z]=all[i],dz=z-hub.z;
    all[i]=[x*c+dz*s,y,hub.z+dz*c-x*s];
  }
  return all;
}
