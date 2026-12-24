// Runway paint at its standard size, plus a three-degree PAPI that responds to
// the camera's height. Lighting layouts are representative; the archive has
// thresholds and pavement but no survey of paint or lamps.
const flightRunwayGlyphs={
  0:[[0,0,0,9],[3,0,3,9],[0,0,3,0],[0,9,3,9]],1:[[1.5,0,1.5,9]],2:[[0,0,3,0],[0,0,0,4.5],[0,4.5,3,4.5],[3,4.5,3,9],[0,9,3,9]],
  3:[[0,0,3,0],[0,4.5,3,4.5],[0,9,3,9],[3,0,3,9]],4:[[3,0,3,9],[0,4,3,4],[0,4,0,9]],5:[[0,0,3,0],[3,0,3,4.5],[0,4.5,3,4.5],[0,4.5,0,9],[0,9,3,9]],
  6:[[0,0,3,0],[3,0,3,4.5],[0,4.5,3,4.5],[0,0,0,9],[0,9,3,9]],7:[[3,0,3,9],[0,9,3,9]],8:[[0,0,0,9],[3,0,3,9],[0,0,3,0],[0,4.5,3,4.5],[0,9,3,9]],
  9:[[0,0,3,0],[3,0,3,9],[0,4.5,3,4.5],[0,4.5,0,9],[0,9,3,9]],L:[[0,0,0,9],[0,0,3,0]],R:[[0,0,0,9],[0,9,3,9],[3,4.5,3,9],[0,4.5,3,4.5],[1,4.5,3,0]],C:[[0,0,0,9],[0,0,3,0],[0,9,3,9]]
};
function paintFlightRunwayMarkings(ctx,painter,camera,field,feet){
  const night=nightLights,white=night?'#a9ad9e':'#e9e8dd';
  const lamps=[];
  for(const runway of flightRunwayEnds){
    if(runway.field!==field)continue;
    const {length,width}=runway,point=(s,t)=>flightRunwayPoint(runway,s,t);
    const middle=point(length/2,0),range=Math.hypot(flightViewAngleDelta(middle[0]-camera.lon)*runway.cos,middle[1]-camera.lat)*flightViewMetresPerDegree;
    if(range>length/2+6500)continue;
    const box=(s0,s1,t0,t1)=>painter.polygon([[point(s0,t0),point(s1,t0),point(s1,t1),point(s0,t1)]],feet,white);
    // Each physical strip appears once per end; paint the shared parts once.
    if(runway.course<180){
      for(let s=90;s<length-110;s+=61)box(s,s+36.5,-.5,.5);
      for(const side of [-1,1])box(8,length-8,side*(width/2-1.4),side*(width/2-.5));
    }
    const stripes=width>=60?8:width>=45?6:3;
    for(let i=0;i<stripes;i++)for(const side of [-1,1]){const t=side*(2.2+i*(width/2-4.5)/stripes);box(7,52,t,t+side*1.9);}
    const letters=runway.label.match(/\d|[LCR]/g)??[],digits=letters.filter(l=>/\d/.test(l)),suffix=letters.find(l=>/\D/.test(l));
    const glyph=(symbol,left,start,scale=2)=>{
      for(const [x0,y0,x1,y1] of flightRunwayGlyphs[symbol]??[]){
        const w=.8,sx=scale;
        box(start+Math.min(y0,y1)*scale-(y0===y1?w:0),start+Math.max(y0,y1)*scale+(y0===y1?w:0),left+Math.min(x0,x1)*sx-w,left+Math.max(x0,x1)*sx+w);
      }
    };
    if(width>=30){
      const start=suffix?88:62;
      if(suffix)glyph(suffix,-3,62);
      digits.forEach((d,i)=>glyph(d,(i-(digits.length-1)/2)*10.5-3,start));
    }
    if(length>1500){
      const aim=length>2400?300:230;
      for(const side of [-1,1]){
        box(aim,aim+45,side*9,side*(width>=45?18:14));
        for(const [s,n] of [[150,3],[450,2],[600,2],[750,1],[900,1]])if(length>2400)for(let i=0;i<n;i++)box(s,s+22.5,side*(9+i*3.3),side*(10.8+i*3.3));
      }
      // Four units, inboard steepest: white above each setting, red below.
      for(let i=0;i<4;i++){
        const [lon,lat]=point(aim+15,-(width/2+15+i*9)),setting=3.5-i/3,v=camera.toView(lon,lat,feet+2);
        const height=(camera.alt-feet)*flightViewFeetToMetres,east=flightViewAngleDelta(camera.lon-lon)*runway.cos,north=camera.lat-lat;
        const before=-(east*Math.sin(runway.course*radians)+north*Math.cos(runway.course*radians))*flightViewMetresPerDegree;
        if(before>120)lamps.push({v,color:Math.atan2(height,before)/radians>setting?'#ffffff':'#ff3326',size:1.5});
      }
    }
    if(night){
      for(const side of [-1,1])for(let s=0;s<=length;s+=61)lamps.push({v:camera.toView(...point(s,side*(width/2+1)),feet+1),color:s>length-610?'#ffcf66':'#fff6df',size:.75});
      for(let t=-width/2;t<=width/2;t+=5)lamps.push({v:camera.toView(...point(-1,t),feet+1),color:'#4dff9a',size:.85});
      if(length>2400)for(let s=30;s<=730;s+=30)lamps.push({v:camera.toView(...point(-s,0),1),color:'#fff3d8',size:1.05});
    }
  }
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(const {v,color,size} of lamps){
    if(v.z<camera.near || v.z>16000)continue;
    const p=camera.toScreen(v);
    if(p.x<0 || p.y<0 || p.x>camera.width || p.y>camera.height || flightViewTerrainOccluded(p.x,p.y,v.z))continue;
    const r=clamp(camera.focal*.34*size/v.z,.75*size,4*size);
    ctx.fillStyle=color;ctx.globalAlpha=.26;ctx.beginPath();ctx.arc(p.x,p.y,r*2.6,0,7);ctx.fill();
    ctx.globalAlpha=1;ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);ctx.fill();
  }
  ctx.restore();
}
