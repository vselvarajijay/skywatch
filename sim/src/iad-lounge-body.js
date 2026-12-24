// Chrysler/Budd Passenger Transfer Vehicle. MWAA gives the overall envelope as
// 54 × 16 × 17½ ft. Side glazing, fluted skin, fenders and the two driving
// stations are based on photographs of the original lounge and in-service 620.
// https://www.flydulles.com/about-airport/history
// https://www.northernvirginiapolicecars.com/Other-Agencies/Virginia/Miscellaneous/i-R8nSNRJ
// https://www.theautopian.com/these-bizarre-bus-like-mobile-lounges-tried-to-revolutionize-airports-now-theyre-relics-of-the-past/
function buildIadLoungeBody(mesh){
  const metal='#d8d9d4', lowerMetal='#b8bcb9', flank=2.44, bodyEnd=7.23;
  const box=(x0,x1,y0,y1,z0,z1,colors)=>mesh.box(x0,x1,y0,y1,z0,z1,colors);
  // Side outlines use (distance along the lounge, height). End outlines use
  // (distance across the lounge, height). Keep the exterior face winding.
  function plate(vertices,normal,color){
    const [a,b,c]=vertices;
    const ab=b.map((v,i)=>v-a[i]),ac=c.map((v,i)=>v-a[i]);
    const n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]];
    if(n[0]*normal[0]+n[1]*normal[1]+n[2]*normal[2]<0)vertices.reverse();
    mesh.face(vertices,color);
  }
  function side(x,yz,color){
    plate(yz.map(([y,z])=>[x,y,z]),[Math.sign(x),0,0],color);
  }
  function end(y,xz,color){
    plate(xz.map(([x,z])=>[x,y,z]),[0,Math.sign(y),0],color);
  }
  function rectangle(a,b,z,h){return [[a,z],[b,z],[b,h],[a,h]];}
  function windowOutline(a,b,z,h,r){
    return [[a+r,z],[b-r,z],[b,z+r],[b,h-r],[b-r,h],[a+r,h],[a,h-r],[a,z+r]];
  }

  // Open truck chassis. The center equipment cabinets are set back from the
  // tires; the light is visible through the gap between axles in a side view.
  for(const s of [-1,1]){
    const x=s*1.23;
    box(x-.11,x+.11,-6.48,6.48,1.24,1.47,'#333839');
  }
  for(const axle of [-4.82,4.82]){
    box(-1.8,1.8,axle-.17,axle+.17,.80,1.08,'#262a2c');
    for(const s of [-1,1]){
      mesh.wheel(s*1.80,axle,.85,.85,.56);
      const x=s*1.48,outer=s*2.17,arch=1.02,z=.85;
      for(let j=0;j<10;j++){
        const arc=(a,r)=>[axle+r*Math.cos(a),z+r*Math.sin(a)];
        const a=(.075+.85*j/10)*Math.PI,b=(.075+.85*(j+1)/10)*Math.PI;
        const p=arc(a,arch),q=arc(b,arch),u=arc(a,arch-.08),v=arc(b,arch-.08);
        side(outer,[p,q,v,u],'#5e6060');
        plate([[x,...p],[outer,...p],[outer,...q],[x,...q]],
          [0,Math.cos((a+b)/2),Math.sin((a+b)/2)],'#646867');
      }
    }
  }
  box(-1.59,1.59,-3.46,3.46,1.10,2.00,{side:'#494d4e',end:'#33373a',roof:'#54595a'});
  box(-1.88,1.88,-6.57,6.57,1.96,2.15,'#424648');
  for(const s of [-1,1]){
    const x=s*1.60;
    for(const y of [-2.79,-1.37,.17,1.74]){
      side(x,rectangle(y,y+1.11,1.23,1.84),'#292e30');
      for(let i=0;i<8;i++){
        const at=y+.10+i*.125;
        side(x+s*.007,rectangle(at,at+.030,1.29,1.77),'#515657');
      }
    }
    side(s*1.89,rectangle(-3.58,3.58,1.10,1.20),'#646b6b');
    for(let i=0;i<15;i++){
      const at=-3.31+i*.46;
      side(s*1.90,rectangle(at,at+.25,1.13,1.175),i%2?'#c6c8bf':'#af5148');
    }
  }
  for(const lift of [-4.64,4.64])box(-1.15,1.15,lift-.37,lift+.37,2.10,2.53,'#373c3e');

  // A shallow barrel roof over the full width with rounded shoulders, like
  // Budd's stainless passenger cars. The original PTV has no lift towers.
  const cross=[[-2.26,2.53],[2.26,2.53],[2.41,2.58],[flank,2.70],
    [flank,5.00],[2.40,5.13],[2.29,5.23],[1.87,5.28],[.88,5.32],
    [0,5.334],[-.88,5.32],[-1.87,5.28],[-2.29,5.23],[-2.40,5.13],
    [-flank,5.00],[-flank,2.70],[-2.41,2.58]];
  const hullColors=['#777f7e','#939b99',lowerMetal,metal,'#c9cec9','#d6d9d3',
    '#e2e3da','#e7e7de','#e9e9e1','#e9e9e1','#e5e5dd','#dce0da','#d3d7d2','#c6cbc7',metal,lowerMetal,'#949d9b'];
  for(let i=0;i<cross.length;i++){
    const [[x,z],[xx,zz]]=[cross[i],cross[(i+1)%cross.length]];
    mesh.face([[x,-bodyEnd,z],[x,bodyEnd,z],[xx,bodyEnd,zz],[xx,-bodyEnd,zz]],hullColors[i]);
  }
  for(const s of [-1,1])end(s*bodyEnd,cross,'#d2d6d0');
  // Splice seams follow the roof curvature, without adding spurious machinery.
  for(const y of [-4.57,-1.50,1.50,4.57]){
    for(let i=5;i<13;i++){
      const [x,z]=cross[i],[xx,zz]=cross[i+1];
      mesh.face([[x,y,z+.004],[x,y+.020,z+.004],[xx,y+.020,zz+.004],[xx,y,zz+.004]],'#bfc4c0');
    }
  }

  const panes=[[-6.29,-4.85],[-2.37,-.84],[-.76,.76],[.84,2.37],[4.85,6.29]];
  for(const s of [-1,1]){
    const x=s*flank;
    for(const [a,b] of panes){
      // Dark rubber gasket and the large, slightly rounded, nearly flush glass.
      side(x+s*.006,windowOutline(a,b,3.43,4.76,.09),'#343d3e');
      side(x+s*.013,windowOutline(a+.055,b-.055,3.48,4.71,.065),'#2f444b');
      side(x+s*.017,[[a+.07,4.40],[b-.07,4.24],[b-.07,4.61],[b-.13,4.68],[a+.13,4.68],[a+.07,4.61]],'#435b61');
    }
    for(const [start,count] of [[2.68,9],[4.80,4]]){
      for(let i=0;i<count;i++){
        const z=start+i*.074;
        side(x+s*.005,rectangle(-7.15,7.15,z,z+.013),'#aeb5b3');
        side(x+s*.006,rectangle(-7.15,7.15,z+.013,z+.029),'#e9e9e2');
      }
    }
    for(const f of [-1,1]){
      // Pressed diagonal end panel and the amber marker just under the roof.
      const y=6.92*f;
      side(x+s*.020,[[7.18*f,2.63],[5.52*f,2.63],[5.50*f,2.76],[7.18*f,4.72]],'#c9cecb');
      side(x+s*.026,[[5.50*f,2.76],[5.56*f,2.78],[7.18*f,4.66],[7.18*f,4.76]],'#aeb7b5');
      side(x+s*.02,rectangle(y-.07,y+.07,4.87,4.96),'#8d6e43');
    }
  }

  for(const f of [-1,1]){
    const at=bodyEnd*f;
    const bumper=6.57*f,back=5.71*f;
    box(-1.82,1.82,Math.min(back,bumper),Math.max(back,bumper),1.42,2.10,
      {side:'#53595a',end:'#4b5051',roof:'#6f7573'});
    // The chassis nose slopes up under the cab's projecting chin. A
    // trapezoidal belly pan closes the space between the headlamp clusters.
    plate([[-.82,6.62*f,1.18],[.82,6.62*f,1.18],[1.02,7.41*f,2.38],[-1.02,7.41*f,2.38]],
      [0,f,-1],'#505759');
    for(const s of [-1,1]){
      plate([[s*.82,6.62*f,1.18],[s*1.02,7.41*f,2.38],[s*1.02,6.24*f,2.38],
        [s*.82,6.24*f,1.18]],[s,0,0],'#444b4c');
    }
    // Twin boarding passages are on either side of the central protruding
    // driving cab. The folded thresholds lie directly beneath the doors.
    end(at+f*.008,windowOutline(-2.22,2.22,2.82,5.03,.12),'#434a49');
    for(const s of [-1,1]){
      const left=s>0?.75:-2.12,right=s>0?2.12:-.75;
      end(at+f*.018,rectangle(left,right,2.84,4.88),'#242c2e');
      for(let j=0;j<2;j++){
        const a=left+.045+j*(right-left)/2,b=a+(right-left)/2-.075;
        end(at+f*.025,rectangle(a,b,2.87,4.80),'#596260');
        end(at+f*.032,rectangle(a+.115,b-.115,3.66,4.66),'#a5b0a9');
        end(at+f*.038,rectangle(a+.145,b-.145,3.70,4.62),'#344a50');
      }
      box(left-.035,right+.035,Math.min(at,at+.17*f),Math.max(at,at+.17*f),2.56,2.77,'#9ea5a1');
    }
    // Cab walls and sloped belly meet at a separate brow below the roof.
    const cab=[[-.65,at,2.64],[.65,at,2.64],[.66,7.65*f,2.07],[-.66,7.65*f,2.07]];
    plate(cab,[0,0,-1],'#5a6060');
    plate([[-.66,7.65*f,2.07],[.66,7.65*f,2.07],[.71,8.18*f,2.70],[-.71,8.18*f,2.70]],[0,f,-1],'#42484a');
    end(8.18*f,rectangle(-.71,.71,2.70,3.76),'#525858');
    const windshield=[[-.71,8.18*f,3.76],[.71,8.18*f,3.76],[.66,8.08*f,4.94],[-.66,8.08*f,4.94]];
    plate(windshield,[0,f,.1],'#373f40');
    plate([[-.61,8.179*f,3.85],[.61,8.179*f,3.85],[.57,8.095*f,4.84],[-.57,8.095*f,4.84]],
      [0,f,.1],'#4c666c');
    plate([[-.53,8.18*f,3.88],[-.49,8.18*f,3.88],[.14,8.115*f,4.63],[.10,8.115*f,4.63]],[0,f,0],'#283236');
    for(const s of [-1,1]){
      side(s*.67,[[at,2.64],[7.65*f,2.07],[8.18*f,2.70],[8.18*f,3.76],[8.08*f,4.94],[at,4.96]],'#555e5f');
      side(s*.68,[[7.31*f,3.87],[8.08*f,3.87],[7.98*f,4.84],[7.31*f,4.84]],'#374d54');
      const lampX=s*1.50,oy=6.59*f;
      box(lampX-.21,lampX+.21,Math.min(oy,oy-.22*f),Math.max(oy,oy-.22*f),1.15,1.93,'#515758');
      for(const [i,color] of ['#d49d60','#bdc3b8','#e5e4ce'].entries()){
        const z=1.29+i*.25;
        const ring=Array.from({length:10},(_,n)=>[lampX+.095*Math.cos(n*Math.PI/5),z+.095*Math.sin(n*Math.PI/5)]);
        end(oy+f*.008,ring,color);
      }
    }
    box(-.73,.73,Math.min(7.13*f,8.23*f),Math.max(7.13*f,8.23*f),4.93,5.015,
      {side:'#596360',end:'#414b4b',roof:'#9da8a5'});
  }
}
