// The parent of these Overture building parts is a broadcast tower, not a solid
// 298 m building. XY values are mapped leg centroids in z14 tile 2619/6333
// (Nov 18, 2026). Platform levels and paint follow the same source. The owner's
// published overall height is 977 ft. Antenna tapers and truss members are schematic.
function sutroTowerModel(b){
  const factor=cityStructures.unit/b.m;
  const legLevels=[
    [13,85.8,3648.5,169.4,3600.5,169.5,3697.1],
    [39,91.4,3648.5,167,3605.3,166.9,3692.4],
    [65,96.8,3648.5,164,3610,163.8,3687.5],
    [91,102.4,3648.5,161.4,3614.5,161.1,3682.5],
    [117,107.8,3648.5,158.4,3619.5,158.4,3677.5],
    [143,113.4,3648.5,155.4,3624.5,155.7,3673],
    [169,120,3648.5,153,3629.7,153,3668.3],
    [195,111.8,3648.5,156.4,3622.8,156.4,3674.5],
    [220.125,104.8,3648.5,160.7,3616.4,160.9,3680.5]
  ];
  const model=[],antennaTop=977*.3048;
  function leg(j,h){
    let i=1;
    while(i<legLevels.length-1 && h>legLevels[i][0])i++;
    const a=legLevels[i-1],c=legLevels[i],t=(h-a[0])/(c[0]-a[0]),col=1+2*j;
    return [(a[col]+t*(c[col]-a[col])-b.u)*factor,(b.v-a[col+1]-t*(c[col+1]-a[col+1]))*factor,h];
  }
  function member(a,c,width,orange,fine=false){model.push({a,c,width,orange,fine});}
  const levels=[0,26,52,78,104,130,156,182,208,232.25];
  for(let j=0;j<3;j++){
    for(let i=1;i<levels.length;i++){
      const orange=i>2 && i%2===1;
      member(leg(j,levels[i-1]),leg(j,levels[i]),2.13,orange);
    }
    const mast=leg(j,232.25);
    for(let i=0;i<6;i++){
      const height=f=>232.25+(antennaTop-232.25)*f/6;
      member([mast[0],mast[1],height(i)],[mast[0],mast[1],height(i+1)],2.1-.22*i,i%2===1);
    }
    const neighbor=(j+1)%3;
    for(const [lower,orange] of [[53,true],[112.5,true],[165.75,true],[196.25,false],[228.25,true]]){
      const low=leg(j,lower),lowEnd=leg(neighbor,lower),top=leg(j,lower+4),topEnd=leg(neighbor,lower+4);
      member(low,lowEnd,.8,orange);member(top,topEnd,.8,orange);
      // Diagonals are only resolved at nearby viewing distances.
      const panels=Math.max(3,Math.round(Math.hypot(top[0]-topEnd[0],top[1]-topEnd[1])/4));
      const along=(a,c,i)=>a.map((v,n)=>v+(c[n]-v)*i/panels);
      for(let i=0;i<panels;i++)member(along(i%2?top:low,i%2?topEnd:lowEnd,i),
        along(i%2?low:top,i%2?lowEnd:topEnd,i+1),.26,orange,true);
    }
  }
  return model;
}

function sutroPaint(orange,night){
  if(night)return orange?'#8d493a':'#929792';
  return orange?'#cc7055':'#e1e1d6';
}

function drawSutroTower(ctx,entry,cy,sy,cp,sp,scale){
  const {b,x,y,f}=entry,pxPerMetre=scale*b.m;
  const project=([east,north,up])=>{
    const forward=pxPerMetre*(sy*east+cy*north);
    return {x:x+pxPerMetre*(cy*east-sy*north),y:y-cp*forward-sp*up*pxPerMetre,f:f+forward,up};
  };
  const strokes=[];
  for(const member of b.sutro){
    if(member.fine && pxPerMetre<.8)continue;
    const a=project(member.a),c=project(member.c);
    const width=Math.max(member.fine?.32:.72,pxPerMetre*member.width);
    strokes.push({a,c,width,orange:member.orange});
  }
  strokes.sort((a,c)=>c.a.f+c.c.f-a.a.f-a.c.f);
  entry.strokes=strokes;
  ctx.lineCap='round';
  for(const {a,c,width,orange} of strokes){
    ctx.strokeStyle=sutroPaint(orange,nightLights);ctx.lineWidth=width;
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(c.x,c.y);ctx.stroke();
  }
  ctx.lineCap='butt';
}
