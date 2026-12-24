// Dulles Plane-Mate, pictured in its apron travel position. The two screw-jack
// fairings stay with the chassis while the passenger room can change height.
// MWAA dimensions: https://www.flydulles.com/airport-overview
// Body and aft stairs: https://commons.wikimedia.org/wiki/File:Mobile_lounges_iad.jpg
// Boarding end: https://rosap.ntl.bts.gov/view/dot/84911/dot_84911_DS1.pdf#page=6
function buildIadPlaneMate(mesh){
  const halfWidth=2.286, tail=-8.05, nose=7.54, floor=2.05;
  const wall='#dddcd3', roof='#eeede5', edge='#c6c6bc', rail='#576060';
  // An arched profile runs the full length of the body. Both upper corners
  // curve into the shallow roof, and the skirt turns underneath the saloon.
  const section=[
    [-2.08,floor],[-halfWidth,floor+.16],[-halfWidth,4.46],[-2.24,4.65],
    [-2.12,4.79],[-1.93,4.88],[-1.54,4.92],[1.54,4.92],
    [1.93,4.88],[2.12,4.79],[2.24,4.65],[halfWidth,4.46],[halfWidth,floor+.16],[2.08,floor]
  ];
  function sectionAt(y){return section.map(([x,z])=>[x,y,z]);}
  function band(a,b,colors){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;
      mesh.face([a[i],a[j],b[j],b[i]],typeof colors==='string'?colors:colors[i]);
    }
  }
  const shades=[edge,wall,'#dfded6','#e6e5dc','#e9e8df',roof,roof,roof,
    '#e8e7df','#e4e3db','#dcdcd3','#d4d6cf',edge,'#858d88'];
  band(sectionAt(tail),sectionAt(nose),shades);
  mesh.face(sectionAt(tail),edge);
  mesh.face(sectionAt(nose),'#939d96');

  // The dark frame is narrower than the large passenger cabin. The end
  // equipment cabinets stop short of the axles and leave daylight underneath.
  mesh.box(-1.16,1.16,-6.94,6.88,.76,1.54,{side:'#434c4c',end:'#535b58',roof:rail,bottom:'#343c3d'});
  for(const y of [-4.24,4.18]){
    mesh.box(-1.83,1.83,y-.22,y+.22,.68,1.12,'#333b3c');
    mesh.box(-.51,.51,y-.60,y+.60,1.22,2.10,'#68726e');
    for(const sign of [-1,1])mesh.wheel(sign*1.81,y,.84,.84,.56);
  }
  mesh.box(-1.84,1.84,-7.63,-5.40,.68,2.04,{side:'#626f6c',end:'#596360',roof:rail,bottom:'#3a4443'});
  mesh.box(-1.61,1.61,5.55,7.27,1.18,2.06,{side:'#75817d',end:'#68716c',roof:rail,bottom:'#404a47'});
  for(const sign of [-1,1]){
    const outside=sign*1.85;
    for(let i=0;i<9;i++){
      const y=-7.47+i*.132;
      mesh.face([[outside,y,.84],[outside,y+.053,.84],[outside,y+.053,1.72],[outside,y,1.72]],'#414d4b');
    }
    mesh.box(sign<0?-1.62:1.31,sign<0?-1.31:1.62,-3.01,2.84,.57,1.19,'#525f5d');
    mesh.box(sign<0?-1.99:1.40,sign<0?-1.40:1.99,6.50,6.87,1.15,1.55,'#3f4847');
  }

  function sidePanel(x,y0,y1,z0,z1,color,bevel=0){
    if(!bevel){
      mesh.face([[x,y0,z0],[x,y1,z0],[x,y1,z1],[x,y0,z1]],color);
      return;
    }
    mesh.face([[x,y0+bevel,z0],[x,y1-bevel,z0],[x,y1,z0+bevel],[x,y1,z1-bevel],
      [x,y1-bevel,z1],[x,y0+bevel,z1],[x,y0,z1-bevel],[x,y0,z0+bevel]],color);
  }
  for(const sign of [-1,1]){
    const x=halfWidth*sign;
    sidePanel(x+sign*.004,tail+.08,nose-.09,2.24,2.28,edge);
    // One window per passenger bay. Broad white mullions are integral to
    // this model's livery; the forward operator's window is taller.
    for(let i=0;i<9;i++){
      const a=-6.49+i*1.44,b=a+.94;
      sidePanel(x+sign*.011,a,b,3.25,4.22,'#7b8882',.048);
      sidePanel(x+sign*.019,a+.035,b-.035,3.30,4.18,'#344947',.025);
      sidePanel(x+sign*.025,a+.038,b-.038,3.97,4.17,'#56716b',.02);
      sidePanel(x+sign*.006,a-.24,a-.224,2.30,4.42,'#c8c9c1');
    }
    sidePanel(x+sign*.008,6.25,7.03,2.60,4.39,'#89948b',.12);
    sidePanel(x+sign*.014,6.31,6.97,2.67,4.32,'#344d49',.09);
    sidePanel(x+sign*.020,6.33,6.95,3.90,4.28,'#597570',.06);
    // Small amber side markers and red rear top marker.
    sidePanel(x+sign*.012,6.49,6.72,4.52,4.59,'#d7a768',.025);
    sidePanel(x+sign*.012,-7.73,-7.48,4.40,4.47,'#af6554',.02);
  }

  // Each jack sits over an axle. In plan the mast has rounded ends and
  // a long fore/aft chord; the narrow top leans slightly toward the rear.
  const finProfile=[[-.70,-.84],[-1,-.43],[-1,.45],[-.73,.82],[0,1],
    [.73,.82],[1,.45],[1,-.43],[.70,-.84],[0,-1]];
  for(const y of [-4.24,4.18]){
    function fin(xRadius,yRadius,z,shift=0){
      return finProfile.map(([x,dy])=>[x*xRadius,y+shift+dy*yRadius,z]);
    }
    const shoe=fin(.44,1.05,4.925),flange=fin(.44,1.05,4.99);
    band(shoe,flange,'#a3aaa3');mesh.face(flange,'#d0d2c8');
    const top=fin(.27,.59,7.49,-.13);
    band(fin(.368,.96,4.98),top,['#c6cbc4','#dadbd2','#e3e3d9','#e7e7dd','#daddd5',
      '#ccd0c8','#c4cbc5','#bdc5be','#bec6bf','#c9cec5']);
    const cap=fin(.27,.59,7.54,-.13);
    band(top,cap,'#808d88');mesh.face(cap,'#adb6ad');
  }

  // Three folded upright sections form the blind aft face. Narrow panel
  // joints, exposed lower hinges and rear lamps read across the apron.
  const back=tail-.012;
  mesh.face([[-2.08,back,2.18],[2.08,back,2.18],[2.08,back,4.63],[1.82,back,4.77],
    [-1.82,back,4.77],[-2.08,back,4.63]],'#969f98');
  for(const [a,b] of [[-2.02,-.89],[-.855,.855],[.89,2.02]]){
    mesh.box(a,b,tail-.09,tail-.02,2.24,4.64,{side:edge,end:'#d3d5ca',roof:roof,bottom:rail});
    for(const x of [a+.09,b-.10])mesh.box(x-.045,x+.045,tail-.132,tail-.085,2.23,2.42,rail);
    mesh.box((a+b)/2-.09,(a+b)/2+.09,tail-.112,tail-.088,4.47,4.53,'#626b62');
    // The stair warnings are red stencils directly on the lower door skin.
    // At the scale of the replay their three rows read as compact red marks.
    const words=[[.29],[.19,.14],[.25]], y=tail-.095;
    for(const [row,widths] of words.entries()){
      const z=2.69-row*.075;
      let x=(a+b-widths.reduce((sum,width)=>sum+width,0)-(widths.length-1)*.04)/2;
      for(const width of widths){
        mesh.face([[x,y,z],[x+width,y,z],[x+width,y,z+.030],[x,y,z+.030]],'#9d6857');
        x+=width+.04;
      }
    }
  }
  for(const sign of [-1,1]){
    const x=sign*2.06;
    mesh.box(x-.095,x+.095,tail-.10,tail,2.17,2.29,'#a34840');
  }

  // The front boarding canopy folds against a full-width glazed end.
  // Short alternating rings carry the accordion profile around the roof too.
  function canopy(y,shrink){
    return section.map(([x,z])=>[x*(1-shrink),y,3.47+(z-3.47)*(1-shrink)]);
  }
  let previous=canopy(nose,0);
  for(let i=1;i<=10;i++){
    const next=canopy(nose+i*.063,i%2===0?.015:.052);
    band(previous,next,i%2===0?'#a0a59b':'#737f77');
    previous=next;
  }
  const frontY=8.205;
  const lip=canopy(frontY,.011);
  band(previous,lip,'#444e48');mesh.face(lip,'#46554f');
  for(const sign of [-1,1]){
    const a=sign<0?-1.98:.045,b=sign<0?-.045:1.98;
    mesh.face([[a,frontY+.012,2.55],[b,frontY+.012,2.55],[b,frontY+.012,4.43],[a,frontY+.012,4.43]],'#80918b');
    mesh.face([[a+.058,frontY+.020,2.81],[b-.058,frontY+.020,2.81],
      [b-.058,frontY+.020,4.35],[a+.058,frontY+.020,4.35]],'#344c48');
    mesh.face([[a+.058,frontY+.026,4.04],[b-.058,frontY+.026,4.10],
      [b-.058,frontY+.026,4.35],[a+.058,frontY+.026,4.35]],'#607a72');
    const x=sign*1.82;
    mesh.box(x-.17,x+.17,7.36,7.47,1.67,1.81,'#c7c4a9');
  }
  mesh.box(-2.03,2.03,7.66,8.23,2.09,2.20,'#72796e');
  for(const y of [-7.40,6.88])mesh.box(-.07,.07,y-.07,y+.07,4.93,5.08,'#b45f45');
}
